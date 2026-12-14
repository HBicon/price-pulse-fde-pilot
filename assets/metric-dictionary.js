(function () {
  'use strict';

  const CATEGORIES = [
    { id: 'ingest', label: '数据接入' },
    { id: 'common', label: '公共计算' },
    { id: 'region', label: '区域指标' },
    { id: 'rule', label: '状态规则' }
  ];

  const METRICS = [
    {
      id: 'ingest-scope',
      category: 'ingest',
      region: '数据接入',
      name: '数据范围',
      page: '数据接入 / 指标口径',
      source: '客户提供的基础报价数据（机型、内存、成色、市场价）',
      formula: '只纳入标准字段完整且通过质量门禁的日快照；指标均来自同一数据版本。',
      nullHandling: '不接入成交、结算、售后或外部三方价格；原始文件不进入公开展示。',
      owner: '数据运营',
      threshold: '同版本可重算'
    },
    {
      id: 'business-date',
      category: 'ingest',
      region: '数据接入',
      name: '业务日期',
      page: '行情总览 / 数据体检',
      source: '基础数据 business_date',
      formula: '按报价业务日期分日归档，不使用上传时间或运行时间替代。',
      nullHandling: '缺日期、非法日期或一份文件混入多个业务日期时阻断入库。',
      owner: '数据运营',
      threshold: 'YYYY-MM-DD 且单日一批'
    },
    {
      id: 'required-fields',
      category: 'ingest',
      region: '数据接入',
      name: '必备字段',
      page: '数据接入',
      source: 'CSV 表头与逐行字段',
      formula: '必备列：业务日期、机型 ID、机型名称、品牌、内存 ID、内存展示值、成色、市场价。',
      nullHandling: '关键字段缺失整批阻断；内存展示值缺失时回退为“内存 + memory_id”并告警。',
      owner: '数据运营',
      threshold: '阻断 + 告警'
    },
    {
      id: 'price-field',
      category: 'ingest',
      region: '数据接入',
      name: '价格字段',
      page: '全站价格 / 导出',
      source: '基础数据 market_price',
      formula: '市场价统一解释为平台竞拍参考价；数值必须有限且不得为负。',
      nullHandling: '空值保留为缺价；0 显示“零价/未报”，不计有效市场价；负数或非有限数值阻断。',
      owner: '数据运营',
      threshold: '≥ 0 且有限'
    },
    {
      id: 'unique-key',
      category: 'ingest',
      region: '数据接入',
      name: '唯一键',
      page: '数据接入 / 数据体检',
      source: 'business_date + model_id + memory_id + condition',
      formula: '同一业务日、同一机型、同一内存、同一成色只允许一个确认价；价格是 SKU 属性，不进入唯一键。',
      nullHandling: '同键同价去重并留痕；同键不同价整批 invalid，不取平均、首条或末条。',
      owner: '数据运营',
      threshold: '冲突即阻断'
    },
    {
      id: 'condition-enum',
      category: 'ingest',
      region: '数据接入',
      name: '成色枚举',
      page: '当日报价单 / 机型详情',
      source: 'condition 字段',
      formula: '固定五类：靓机、小花、大花、外爆、内爆。',
      nullHandling: '空值、错别字或枚举外取值阻断入库，不做模糊映射猜测。',
      owner: '数据运营',
      threshold: '精确匹配'
    },
    {
      id: 'batch-coverage',
      category: 'ingest',
      region: '数据接入',
      name: '覆盖比与批次状态',
      page: '数据体检 / 数据接入',
      source: '当日唯一键数 ÷ 近期最高覆盖唯一键数',
      formula: '≥90% 为 complete；75%–90% 为 warning；<75% 为 partial。',
      nullHandling: '缺失 SKU 保留缺口，不补 0、不补昨日价；warning/partial 保留展示并强披露。',
      owner: '数据运营',
      threshold: '90% / 75%'
    },
    {
      id: 'batch-replace',
      category: 'ingest',
      region: '数据接入',
      name: '重跑与覆盖留痕',
      page: '数据接入 / 数据体检',
      source: '批次号、覆盖原因、数据版本',
      formula: '同一业务日重新提交时生成新批次号和 data_version，并记录覆盖原因。',
      nullHandling: '不做无痕覆盖；失败时保留上一成功快照。',
      owner: '数据运营',
      threshold: '新批次号 + 原因'
    },
    {
      id: 'sku-universe',
      category: 'common',
      region: '公共计算',
      name: 'SKU 宇宙',
      page: '行情总览 / 品牌监控',
      source: '机型 ID + 内存 ID + 成色',
      formula: 'SKU = model_id + memory_id + condition；有效 SKU 要求当日市场价 > 0。',
      nullHandling: '缺价 SKU 不计有效样本，不转为 0 元。',
      owner: '数据运营',
      threshold: '价格 > 0'
    },
    {
      id: 'adjacent-comparable',
      category: 'common',
      region: '公共计算',
      name: '相邻日可比',
      page: '行情总览 / 机型榜',
      source: '当前日与前一个自然日同 SKU 正价',
      formula: 'r = P_t ÷ P_{t−1} − 1；仅当两个价格均 > 0 时成立。',
      nullHandling: '新增、退出、零价、缺价或前一日缺失时不计算涨跌，显示“—”。',
      owner: '行情运营',
      threshold: '双正价'
    },
    {
      id: 'missing-price',
      category: 'common',
      region: '公共计算',
      name: '缺价处理',
      page: '当日报价单 / 机型详情',
      source: 'market_price 为空或价格行缺失',
      formula: '缺价显示“—”；不参与指数、趋势、品牌强弱和涨跌结论。',
      nullHandling: '禁止补 0、补昨日价、插值或解释为降价。',
      owner: '数据运营',
      threshold: '显式缺失'
    },
    {
      id: 'single-large-move',
      category: 'common',
      region: '公共计算',
      name: '单日大幅变价',
      page: '行情总览 / 数据体检 / 运营待办',
      source: '相邻日同 SKU 变化率',
      formula: '|P_t ÷ P_{t−1} − 1| > 30% 记为单日大幅变价。',
      nullHandling: '原始报价完整保留，仅从稳健指数、稳健趋势、品牌热力和有效排序中统计隔离；原始动能保留。',
      owner: '行情运营',
      threshold: '±30%'
    },
    {
      id: 'interval-large-move',
      category: 'common',
      region: '公共计算',
      name: '区间大幅变价',
      page: '品牌监控 / 机型榜',
      source: '窗口内同 SKU 首末正价',
      formula: '|P_last ÷ P_first − 1| > 30% 记为区间大幅变价。',
      nullHandling: '保留首末原始价；不进入品牌热力与品牌区间广度，待观察是否集中于少数 SKU。',
      owner: '行情运营',
      threshold: '±30%'
    },
    {
      id: 'robust-index',
      category: 'common',
      region: '公共计算',
      name: '稳健指数',
      page: '行情总览 / 价格走势',
      source: '相邻日同 SKU 非零且未统计隔离的涨跌',
      formula: '每日取非零且 |r| ≤ 30% 的涨跌中位数，窗口首日归一为 100，逐日复利。',
      nullHandling: '没有可比样本时显示“无可比”，不写 0；首日无前一日时显示“—”。',
      owner: '行情运营',
      threshold: '中位数'
    },
    {
      id: 'raw-momentum-index',
      category: 'common',
      region: '公共计算',
      name: '原始动能指数',
      page: '行情总览 / 价格走势',
      source: '相邻日同 SKU 全部非零涨跌',
      formula: '每日取全部非零涨跌中位数，窗口首日归一为 100，逐日复利。',
      nullHandling: '保留单日大幅变价影响，用于与稳健指数对照，不修改原始报价。',
      owner: '行情运营',
      threshold: '中位数'
    },
    {
      id: 'breadth',
      category: 'common',
      region: '公共计算',
      name: '涨跌广度',
      page: '行情总览 / 行情简报',
      source: '相邻日同 SKU 可比样本',
      formula: '上涨 = count(r > 0)，下跌 = count(r < 0)，持平 = count(r = 0)，可比 = 三者之和。',
      nullHandling: '方向计数保留大幅变价 SKU，同时将大幅变价数量单列。',
      owner: '行情运营',
      threshold: '可比 > 0'
    },
    {
      id: 'main-config',
      category: 'common',
      region: '公共计算',
      name: '主配置口径',
      page: '机型榜 / 机型详情',
      source: '同机型全部实际内存配置',
      formula: '优先最新日有效成色数 → 窗口有效报价数 → 最新最高价 → memory_id 稳定排序。',
      nullHandling: '主配置只用于机型榜代表展示；详情仍可切换全部实际内存。',
      owner: '产品/指标负责人',
      threshold: '稳定排序'
    },
    {
      id: 'sample-threshold',
      category: 'common',
      region: '公共计算',
      name: '样本门槛',
      page: '品牌监控 / 行情简报',
      source: '品牌或成色可比 SKU',
      formula: '可比样本 < 5 显示“样本不足”；可比 ≥ 5 但变动样本 < 5 显示“少动”。',
      nullHandling: '不输出品牌强弱、中位变动或结构性结论。',
      owner: '行情运营',
      threshold: '最小 5 条'
    },
    {
      id: 'analysis-window',
      category: 'common',
      region: '公共计算',
      name: '分析窗口与归一',
      page: '全站筛选',
      source: '以所选业务日为终点向前回溯',
      formula: 'start = 日期索引 − windowDays + 1；窗口首日稳健/原始指数均归一为 100。',
      nullHandling: '窗口只改变起算日，不改变唯一键、统计隔离或样本门槛；历史日期明确标记窗口终点。',
      owner: '行情运营',
      threshold: '7D / 15D / 30D / 90D'
    },
    {
      id: 'median-quantile',
      category: 'common',
      region: '公共计算',
      name: '统计与精度',
      page: '全站',
      source: '有效样本分布',
      formula: '聚合优先使用中位数与四分位；P25/P75 使用线性插值；指数保留 2 位，价格展示取整。',
      nullHandling: '空样本显示“—”，不显示 0 或空字符串。',
      owner: '产品/指标负责人',
      threshold: '中位数 / 线性插值'
    },
    {
      id: 'freshness',
      category: 'region',
      region: '行情总览',
      name: '数据新鲜度',
      page: '行情总览顶部状态条',
      source: '最新业务日、批次状态、发布时间、数据版本',
      formula: '状态取当前日快照质量；超过刷新时限时标记过期并保留上一成功快照。',
      nullHandling: '无批次显示“暂无已发布批次”，不清零；过期保留最后成功数据并提示。',
      owner: '数据运营',
      threshold: '当前批次可见'
    },
    {
      id: 'valid-rate',
      category: 'region',
      region: '行情总览',
      name: '有价率与零价',
      page: '行情总览覆盖卡 / 数据体检',
      source: '正价唯一键 ÷ 当日唯一键',
      formula: '有价率 = 正价唯一键 ÷ 当日唯一键；零价/缺价 = 价格 ≤ 0 或空值的唯一键。',
      nullHandling: '零价计入分母但不算有效市场价；缺失不补 0。',
      owner: '数据运营',
      threshold: '关注 < 90%'
    },
    {
      id: 'two-day-match',
      category: 'region',
      region: '行情总览 / 数据体检',
      name: '最新两日匹配率',
      page: '数据体检指标卡',
      source: '当前日与前一自然日同 SKU 正价交集',
      formula: '匹配率 = 两日同 SKU 均有正价数 ÷ max(两日有效 SKU 数)。',
      nullHandling: '首日无前一日时显示基准；匹配率低不等于价格下跌。',
      owner: '数据运营',
      threshold: '关注 < 85%'
    },
    {
      id: 'brand-period-matrix',
      category: 'region',
      region: '品牌监控',
      name: '品牌 × 周期矩阵',
      page: '品牌监控顶部矩阵',
      source: '品牌内同 SKU 在 7D / 15D / 30D / 90D 首末正价',
      formula: '各窗口独立计算 r = P_last ÷ P_first − 1；剔除持平与 |r| > 30% 后取中位。',
      nullHandling: '至少 3 个窗口有效才输出一致上涨、一致下跌、短长背离或方向分化；否则显示证据有限。',
      owner: '行情运营',
      threshold: '可比 ≥ 5，变动 ≥ 5'
    },
    {
      id: 'brand-heatmap',
      category: 'region',
      region: '品牌监控',
      name: '品牌 × 成色区间变动',
      page: '品牌监控热力矩阵',
      source: '品牌 × 成色内同 SKU 窗口首末正价',
      formula: '对每个品牌与成色组合计算同 SKU 区间变化中位；角标显示变动率。',
      nullHandling: '单日大幅变价按区间变化 > ±30% 隔离；样本不足 5 显示“样本不足”，变动不足 5 显示“少动”。',
      owner: '行情运营',
      threshold: '可比 ≥ 5，变动 ≥ 5'
    },
    {
      id: 'brand-day-change',
      category: 'region',
      region: '品牌监控',
      name: '品牌日变动',
      page: '品牌监控表 / 行情简报',
      source: '品牌内相邻日同 SKU 非零未隔离涨跌',
      formula: '取品牌内同 SKU 非零且 |r| ≤ 30% 的日中位，并同步展示上涨 / 下跌 / 持平家数。',
      nullHandling: '样本不足不输出强弱；日信号与区间热力分开表达。',
      owner: '行情运营',
      threshold: '样本 ≥ 5'
    },
    {
      id: 'brand-ranking',
      category: 'region',
      region: '品牌监控',
      name: '品牌强弱',
      page: '行情简报 / 品牌监控',
      source: '品牌日变动或当前窗口区间变动',
      formula: '在样本有效的品牌中按变动中位排序，输出最强和最弱。',
      nullHandling: '样本不足或变动不足的品牌不参与强弱结论。',
      owner: '行情运营',
      threshold: '有效样本'
    },
    {
      id: 'model-price-change',
      category: 'region',
      region: '机型榜',
      name: '当前价与日涨跌',
      page: '机型榜 / 机型详情',
      source: '代表内存 × 代表成色当日正价与前一自然日同 SKU 价',
      formula: '当前价 = 当日正价；日涨跌 = 当前价 ÷ 前一日价 − 1；金额差 = 当前价 − 前一日价。',
      nullHandling: '前一日缺价显示“—”；当前日无正价不进入默认榜单。',
      owner: '行情运营',
      threshold: '双正价'
    },
    {
      id: 'model-window-change',
      category: 'region',
      region: '机型榜',
      name: '机型期内变化',
      page: '机型榜「期内」列',
      source: '当前 SKU 在所选窗口的首末正价',
      formula: '期内变化 = 当前价 ÷ 窗口内首个正价 − 1；显示覆盖天数 ÷ 窗口天数。',
      nullHandling: '只有一个有效报价日时不计算累计值，显示“单点”。',
      owner: '行情运营',
      threshold: '至少 2 个正价日'
    },
    {
      id: 'effective-volatility',
      category: 'region',
      region: '机型榜',
      name: '有效波动排序',
      page: '机型榜排序',
      source: '|日涨跌| × log10(当前价 + 10)',
      formula: '优先排列非单日大幅变价机型，再按波动排序分降序。',
      nullHandling: '单日大幅变价不参与默认有效波动排序，可单独筛选。',
      owner: '行情运营',
      threshold: '非大幅变价优先'
    },
    {
      id: 'model-status',
      category: 'region',
      region: '机型榜',
      name: '机型行状态',
      page: '机型榜状态列',
      source: '日涨跌与期内变化阈值',
      formula: '单日大幅 |日涨跌| > 30%；区间大幅 |期内| > 30%；重点异动 ≥ 5%；持续观察 ≥ 2%；其余平稳。',
      nullHandling: '无可比单独显示；状态同时使用文字和视觉标识。',
      owner: '行情运营',
      threshold: '30% / 5% / 2%'
    },
    {
      id: 'daily-quote-sheet',
      category: 'region',
      region: '当日报价单',
      name: '五类成色报价表',
      page: '当日报价单',
      source: '所选业务日 机型 + 内存 + 成色',
      formula: '按机型与内存逐行展开五类成色价格；0 显示“零价/未报”，缺价显示“—”。',
      nullHandling: '不合并机型/型号单元格；页面不展示机型 ID，导出保留 ID 以便追溯。',
      owner: '采购/报价',
      threshold: '五类固定成色'
    },
    {
      id: 'quote-export',
      category: 'region',
      region: '当日报价单',
      name: '报价单导出',
      page: '当日报价单 / 机型榜',
      source: '当前日期、品牌与搜索筛选结果',
      formula: '导出当前筛选下全部行，不受分页限制；CSV 使用 UTF-8 BOM。',
      nullHandling: '缺失价留空，0 原样保留；导出带参考价声明、业务日期与数据版本。',
      owner: '采购/报价',
      threshold: '同筛选全量'
    },
    {
      id: 'sku-30d-stats',
      category: 'region',
      region: '机型详情',
      name: '近 30 日中位与区间',
      page: '机型详情报价参考',
      source: '最近 30 个自然日同 SKU 正价（剔除单日大幅变价样本）',
      formula: 'median、P25、P75；样本 = 有效样本天数 ÷ 30；振幅 = (最高 − 最低) ÷ 中位 × 100%。',
      nullHandling: '缺价日不补 0；剔除大幅变价后仍显示有效样本数。',
      owner: '采购/报价',
      threshold: '30 日固定回看'
    },
    {
      id: 'price-position',
      category: 'region',
      region: '机型详情',
      name: '价格位置',
      page: '机型详情报价参考',
      source: '当前价与近 30 日 P25 / P75',
      formula: '当前价 ≤ P25 为低位；≥ P75 为高位；位于两者之间为区间内；P25 = P75 标窄区间。',
      nullHandling: '当日无报价时明确标记，不用当前价硬判位置。',
      owner: '采购/报价',
      threshold: 'P25 / P75'
    },
    {
      id: 'sku-trend',
      category: 'region',
      region: '机型详情',
      name: 'SKU 价格趋势',
      page: '机型详情趋势图',
      source: '窗口内同 SKU 每日正价',
      formula: '仅连接相邻有价日，缺价断开、不插值；大幅变价节点用虚线环标记。',
      nullHandling: '窗口内无正价显示空状态；不把缺价画成 0。',
      owner: '行情运营',
      threshold: '相邻有价日'
    },
    {
      id: 'memory-condition-matrix',
      category: 'region',
      region: '机型详情',
      name: '内存 × 成色矩阵',
      page: '机型详情矩阵',
      source: '同机型实际内存 × 五类成色',
      formula: '单元格展示当日价格与日涨跌，可切换详情 SKU。',
      nullHandling: '缺价“—”，零价“零价/未报”；不补齐不存在的内存配置。',
      owner: '采购/报价',
      threshold: '实际配置'
    },
    {
      id: 'condition-spread',
      category: 'region',
      region: '成色结构',
      name: '成色价差与折扣',
      page: '行情总览成色结构',
      source: '同日同机型同主内存的靓机与目标成色',
      formula: '价差 = P目标 − P靓机；折扣 = P目标 ÷ P靓机 − 1；只对异价样本求中位。',
      nullHandling: '同价样本单列，不进入中位价差和折扣；倒挂独立计数。',
      owner: '行情运营',
      threshold: '同日同配置'
    },
    {
      id: 'same-price-sequence',
      category: 'region',
      region: '成色结构',
      name: '三档同价序列',
      page: '行情总览 / 运营待办',
      source: '主配置窗口内靓机 / 小花 / 大花逐日价格',
      formula: '窗口内每日三类成色均有正价且逐日完全相等，计入同价机型。',
      nullHandling: '只进入成色映射复核，不当作真实无折价，也不直接判定错误。',
      owner: '数据运营',
      threshold: '完整窗口一致'
    },
    {
      id: 'change-distribution',
      category: 'region',
      region: '价格结构',
      name: '涨跌九档分布',
      page: '行情总览价格结构',
      source: '当日同 SKU 非大幅变价涨跌',
      formula: '按 ≤−10%、−10~−5%、−5~−3%、−3~−1%、−1~+1%、+1~+3%、+3~+5%、+5~+10%、>+10% 分档。',
      nullHandling: '单日大幅变价单列，不混入稳健分布；无可比显示空状态。',
      owner: '行情运营',
      threshold: '排除 ±30% 以上'
    },
    {
      id: 'price-band',
      category: 'region',
      region: '价格结构',
      name: '价格带压力',
      page: '行情总览价格结构',
      source: '当日同 SKU 非大幅变价涨跌 × 当前价格带',
      formula: '按当前价分为六段，计算各段样本数与涨跌中位；样本 ≥ 5 时最低段标“承压”、最高段标“走强”。',
      nullHandling: '样本 < 5 显示“样本不足”，不输出压力结论。',
      owner: '行情运营',
      threshold: '分段样本 ≥ 5'
    },
    {
      id: 'task-queue',
      category: 'region',
      region: '运营待办',
      name: '运营待办队列',
      page: '运营待办',
      source: '大幅变价、异动、覆盖、同价与字段缺口',
      formula: '按单日大幅变价、区间大幅变价、机型异动、品牌异动、数据缺口、成色映射生成；同对象同日同类型只留一条。',
      nullHandling: '超大波动只记录观察，不要求改价；数据缺口和同价映射进入核验；忽略需填原因。',
      owner: '行情运营',
      threshold: '见各触发规则'
    },
    {
      id: 'market-brief',
      category: 'region',
      region: '行情简报',
      name: '行情简报',
      page: '行情总览 / 顶栏',
      source: '当前筛选状态、数据版本与动态指标',
      formula: '串联日期、范围、成色、窗口、稳健/原始指数、广度、品牌强弱、最大异动、质量与动作建议。',
      nullHandling: '无样本时不编造结论；必须保留“参考价 · 非成交价”与统计隔离说明。',
      owner: '行情运营',
      threshold: '同筛选同版本'
    },
    {
      id: 'status-complete',
      category: 'rule',
      region: '状态规则',
      name: 'complete',
      page: '批次状态 / 数据体检',
      source: '当日行数 ÷ 近期最高覆盖',
      formula: '覆盖 ≥ 90%。',
      nullHandling: '正常进入行情计算。',
      owner: '数据运营',
      threshold: '≥ 90%'
    },
    {
      id: 'status-warning',
      category: 'rule',
      region: '状态规则',
      name: 'warning',
      page: '批次状态 / 数据体检',
      source: '当日行数 ÷ 近期最高覆盖',
      formula: '覆盖 ≥ 75% 且 < 90%。',
      nullHandling: '可展示但提示覆盖偏低；缺失 SKU 不参与涨跌。',
      owner: '数据运营',
      threshold: '75%–90%'
    },
    {
      id: 'status-partial',
      category: 'rule',
      region: '状态规则',
      name: 'partial',
      page: '批次状态 / 数据体检',
      source: '当日行数 ÷ 近期最高覆盖',
      formula: '覆盖 < 75%。',
      nullHandling: '保留追溯展示并强披露；缺失 SKU 不参与比较。',
      owner: '数据运营',
      threshold: '< 75%'
    },
    {
      id: 'status-invalid',
      category: 'rule',
      region: '状态规则',
      name: 'invalid',
      page: '数据接入 / 数据体检',
      source: '冲突键、关键字段错误、非法价格或混批',
      formula: '任一阻断项存在即整批 invalid。',
      nullHandling: '不进入行情计算；列出冲突键、错误行和原因，人工确认后重提。',
      owner: '数据运营',
      threshold: '阻断失败'
    },
    {
      id: 'status-stale',
      category: 'rule',
      region: '状态规则',
      name: '失败 / 过期 / 无批次',
      page: '全站顶部状态条',
      source: '调度与批次时间',
      formula: '拉取、下载或解析失败记 failed；最新批次未按时更新记过期；无批次显示暂无。',
      nullHandling: '保留最后成功快照；不清空页面、不显示 0 代替无数据。',
      owner: '系统任务 / 数据运营',
      threshold: '保留上一快照'
    },
    {
      id: 'rule-isolation',
      category: 'rule',
      region: '状态规则',
      name: '大幅变价统计隔离',
      page: '行情总览 / 品牌监控',
      source: '同 SKU 日变化或区间变化 > ±30%',
      formula: '单日大幅变价从稳健指数、稳健趋势、固定队列、品牌热力和有效排序中隔离；原始动能指数保留。',
      nullHandling: '不判定报价异常，不修改原始价，不隐藏原始报价。',
      owner: '行情运营',
      threshold: '±30%'
    },
    {
      id: 'rule-insufficient',
      category: 'rule',
      region: '状态规则',
      name: '样本不足 / 少动',
      page: '品牌监控 / 行情简报',
      source: '品牌或成色组合内可比样本',
      formula: '可比 < 5 → 样本不足；可比 ≥ 5 且变动 < 5 → 少动。',
      nullHandling: '不输出强弱或中位变化，防止单一 SKU 主导结论。',
      owner: '行情运营',
      threshold: '5 条'
    }
  ];

  const DOMAINS = [
    {
      domain: '平台竞拍参考价',
      included: true,
      usage: '行情指数、品牌与机型涨跌、成色价差、机型参考价。',
      boundary: '平台内回收商报价与平台自身销售价综合计算，不引入外部三方价格；不是成交价、结算价或利润价。'
    },
    {
      domain: '成交订单',
      included: false,
      usage: '未接入，不进入看板或简报。',
      boundary: '成交分析需另建数据域，不能与本看板参考价混算。'
    },
    {
      domain: '结算与成本',
      included: false,
      usage: '未接入，不参与毛利、结算或资金成本结论。',
      boundary: '结算价、补贴和成本需单独建模，不能反推本看板报价。'
    },
    {
      domain: '售后与质量',
      included: false,
      usage: '未接入，不参与退货率或质量结论。',
      boundary: '售后原因与责任归属需另建数据域。'
    },
    {
      domain: '其他报价单',
      included: false,
      usage: '未接入当前口径。',
      boundary: '新增报价单必须确认名称、取价字段和业务边界后再单列版本。'
    },
    {
      domain: '原始文件与凭证',
      included: false,
      usage: '仅用于本地任务与审计，不进入公开展示。',
      boundary: '原始文件、Token、密钥和内部接口地址不得进入静态评审包。'
    }
  ];

  const LINEAGE = [
    {
      step: '01',
      title: '基础数据接入',
      input: '客户 CSV：业务日期、机型、内存、成色、市场价',
      process: '校验表头、必备字段、日期格式和单日批次边界',
      output: '原始导入记录、批次号和校验摘要',
      gate: '缺关键列、混批或非法日期整批阻断'
    },
    {
      step: '02',
      title: 'SKU 归一',
      input: '标准字段与价格',
      process: '生成 business_date + model_id + memory_id + condition 唯一键；空价保留、零价标记',
      output: 'DWD 报价明细（演示为浏览器内存快照）',
      gate: '冲突价、负价、非有限值、枚举外成色整批 invalid'
    },
    {
      step: '03',
      title: '质量与批次',
      input: '当日唯一键与近期最高覆盖基线',
      process: '判定 complete / warning / partial / invalid，统计零价、缺内存与大幅变价',
      output: '日快照质量状态与异常清单',
      gate: '缺失 SKU 不补 0、不补昨日价；invalid 不进入指标'
    },
    {
      step: '04',
      title: '日快照与版本',
      input: '已通过门禁的报价明细',
      process: '生成 data_version 与批次元数据；同日重跑生成新批次并记录原因',
      output: '可追溯日快照集合',
      gate: '不无痕覆盖；失败保留上一成功快照'
    },
    {
      step: '05',
      title: '统一指标计算',
      input: '日快照 + 日期 / 窗口 / 成色 / 范围筛选',
      process: '相邻日同 SKU 比较、±30% 统计隔离、中位数聚合、样本门槛、成色价差与待办生成',
      output: '指数、广度、品牌、机型、结构与待办结果',
      gate: '页面、导出与指标字典使用同一口径；样本 < 5 不输出强弱'
    },
    {
      step: '06',
      title: '页面与导出',
      input: '统一指标结果与筛选状态',
      process: '渲染总览、品牌、机型、报价单、待办与质量页面；生成可复制简报和 CSV',
      output: '运营看板、参考价摘要与导出文件',
      gate: '参考价声明、统计隔离说明和覆盖限制不可移除'
    }
  ];

  window.PricePulseDictionary = {
    version: '1.0.0',
    updatedAt: '2026-12-14',
    categories: CATEGORIES,
    metrics: METRICS,
    domains: DOMAINS,
    lineage: LINEAGE
  };
})();
