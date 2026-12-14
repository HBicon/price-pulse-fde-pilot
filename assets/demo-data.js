(function () {
  'use strict';

  const CONDITIONS = ['靓机', '小花', '大花', '外爆', '内爆'];
  const MEMORIES = [
    { id: 'M128', label: '128G', factor: 0.86 },
    { id: 'M256', label: '256G', factor: 1 },
    { id: 'M512', label: '512G', factor: 1.24 }
  ];
  const CONDITION_FACTORS = {
    靓机: 1,
    小花: 0.955,
    大花: 0.89,
    外爆: 0.78,
    内爆: 0.66
  };
  const CONDITION_BIAS = {
    靓机: 0,
    小花: -0.00008,
    大花: -0.0002,
    外爆: 0.00008,
    内爆: 0.00014
  };

  const CATALOG = [
    {
      brand: '苹果',
      trend: 0.00018,
      models: [
        { id: 'APL-15P', name: 'iPhone 15 Pro', base: 6100, trend: 0.00008 },
        { id: 'APL-14', name: 'iPhone 14', base: 3850, trend: -0.00002 },
        { id: 'APL-13', name: 'iPhone 13', base: 2850, trend: -0.00001 }
      ]
    },
    {
      brand: '华为',
      trend: 0.00032,
      models: [
        { id: 'HUA-60P', name: 'Mate 60 Pro', base: 5480, trend: 0.00011 },
        { id: 'HUA-P70', name: 'Pura 70', base: 4680, trend: 0.00004 },
        { id: 'HUA-M50', name: 'Mate 50', base: 3620, trend: 0.00002 }
      ]
    },
    {
      brand: '小米',
      trend: -0.00022,
      models: [
        { id: 'XMI-14', name: '小米 14', base: 3260, trend: -0.00006 },
        { id: 'XMI-K70', name: '红米 K70', base: 2080, trend: 0.00002 },
        { id: 'XMI-13', name: '小米 13', base: 2650, trend: -0.00003 }
      ]
    },
    {
      brand: 'vivo',
      trend: 0.00006,
      models: [
        { id: 'VIV-X100', name: 'vivo X100', base: 3580, trend: 0.00003 },
        { id: 'VIV-IQ12', name: 'iQOO 12', base: 3220, trend: 0.00008 },
        { id: 'VIV-S18', name: 'vivo S18', base: 2350, trend: 0.00001 }
      ]
    },
    {
      brand: 'OPPO',
      trend: -0.0001,
      models: [
        { id: 'OPP-X7', name: 'Find X7', base: 3520, trend: -0.00004 },
        { id: 'OPP-R12', name: 'Reno 12', base: 2260, trend: -0.00001 },
        { id: 'OPP-R11', name: 'Reno 11', base: 1980, trend: -0.00002 }
      ]
    },
    {
      brand: '荣耀',
      trend: 0.00019,
      models: [
        { id: 'HON-M6', name: 'Magic6', base: 3380, trend: 0.00006 },
        { id: 'HON-90', name: '荣耀 90', base: 1700, trend: 0.00001 },
        { id: 'HON-100', name: '荣耀 100', base: 2450, trend: 0.00003 }
      ]
    },
    {
      brand: '三星',
      trend: -0.00026,
      models: [
        { id: 'SAM-S24', name: 'Galaxy S24', base: 4250, trend: -0.00008 },
        { id: 'SAM-A55', name: 'Galaxy A55', base: 2050, trend: -0.00003 },
        { id: 'SAM-S23', name: 'Galaxy S23', base: 3650, trend: -0.00005 }
      ]
    },
    {
      brand: '一加',
      trend: 0.00012,
      models: [
        { id: 'ONE-12', name: '一加 12', base: 3060, trend: 0.00005 },
        { id: 'ONE-ACE3', name: '一加 Ace 3', base: 2120, trend: 0.00002 },
        { id: 'ONE-11', name: '一加 11', base: 2680, trend: 0.00003 }
      ]
    }
  ];

  const END_DATE = '2026-12-13';
  const TOTAL_DAYS = 90;
  const DATA_VERSION = 'PP-DEMO-20261214-01';

  function offsetDate(dateString, offset) {
    const parts = dateString.split('-').map(Number);
    const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offset));
    return date.toISOString().slice(0, 10);
  }

  function hashString(value) {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) / 4294967295;
  }

  function noise(key, dayIndex) {
    return (hashString(`${key}|${dayIndex}`) * 2 - 1) * 0.0052;
  }

  function marketDrift(dayIndex) {
    return 0.00022 + Math.sin(dayIndex / 8.5) * 0.0021 + Math.cos(dayIndex / 19) * 0.0007;
  }

  function roundPrice(value) {
    return Math.max(100, Math.round(value / 10) * 10);
  }

  function buildDemoDataset() {
    const dates = Array.from({ length: TOTAL_DAYS }, (_, index) =>
      offsetDate(END_DATE, index - TOTAL_DAYS + 1)
    );
    const priceBook = new Map();
    const rows = [];
    const warnings = [];

    dates.forEach((businessDate, dayIndex) => {
      const isWarningDay = dayIndex === 78;
      const isPartialDay = dayIndex === 84;
      const isLatestDay = dayIndex === TOTAL_DAYS - 1;
      const isSixDaysAgo = dayIndex === TOTAL_DAYS - 7;
      const batchId = `B-${businessDate.replaceAll('-', '')}-01`;

      CATALOG.forEach((brandGroup) => {
        brandGroup.models.forEach((model) => {
          MEMORIES.forEach((memory) => {
            const xiaomiMapping = model.id === 'XMI-14';
            // 小米 14 256G 作为“三档同价”样例，全窗口保持完整，便于验证成色映射复核。
            const xiaomiSkipped = false;

            CONDITIONS.forEach((condition) => {
              const skuKey = `${model.id}|${memory.id}|${condition}`;
              const presenceHash = hashString(`${skuKey}|presence|${dayIndex}`);
              const shouldSkip =
                xiaomiSkipped ||
                (!xiaomiMapping && (
                  (isWarningDay && presenceHash < 0.22) ||
                  (isPartialDay && presenceHash < 0.44)
                ));

              if (shouldSkip) return;

              let price;
              if (xiaomiMapping && (condition === '小花' || condition === '大花')) {
                price = priceBook.get(`${model.id}|${memory.id}|靓机`);
              } else {
                const previous = priceBook.get(skuKey);
                if (!previous) {
                  const initialNoise = 0.96 + hashString(`${skuKey}|initial`) * 0.08;
                  price = roundPrice(
                    model.base *
                    memory.factor *
                    CONDITION_FACTORS[condition] *
                    initialNoise
                  );
                } else {
                  const dailyChange =
                    marketDrift(dayIndex) +
                    brandGroup.trend +
                    model.trend +
                    CONDITION_BIAS[condition] +
                    noise(skuKey, dayIndex);
                  price = roundPrice(previous * (1 + dailyChange));
                }
              }

              // 合成行情：保留单日大幅变价样例，供稳健指数统计隔离验证。
              if (dayIndex > 0) {
                if (isLatestDay && skuKey === 'HUA-60P|M256|小花') {
                  price = roundPrice(priceBook.get(skuKey) * 1.38);
                }
                if (isLatestDay && skuKey === 'VIV-X100|M256|小花') {
                  price = roundPrice(priceBook.get(skuKey) * 0.68);
                }
                if (isSixDaysAgo && skuKey === 'HON-M6|M256|小花') {
                  price = roundPrice(priceBook.get(skuKey) * 1.32);
                }
              }

              priceBook.set(skuKey, price);

              if (isLatestDay && skuKey === 'VIV-X100|M128|大花') {
                return;
              }

              let marketPrice = price;
              if (isLatestDay && skuKey === 'OPP-X7|M512|外爆') {
                marketPrice = 0;
              }
              if (isLatestDay && skuKey === 'HON-M6|M128|内爆') {
                marketPrice = 0;
              }
              if (isLatestDay && skuKey === 'SAM-S24|M256|内爆') {
                marketPrice = null;
              }

              const memoryLabel =
                isLatestDay && skuKey === 'APL-15P|M512|靓机' ? '' : memory.label;

              rows.push({
                business_date: businessDate,
                model_id: model.id,
                model_name: model.name,
                brand: brandGroup.brand,
                memory_id: memory.id,
                memory: memoryLabel,
                condition,
                market_price: marketPrice,
                quote_source: '合成基础数据',
                batch_id: batchId
              });
            });
          });
        });
      });
    });

    warnings.push(
      {
        date: dates[78],
        type: 'warning',
        message: '合成覆盖波动：约 78% 覆盖率，用于验证 warning 状态。'
      },
      {
        date: dates[84],
        type: 'partial',
        message: '合成覆盖波动：约 56% 覆盖率，用于验证 partial 状态。'
      },
      {
        date: dates[TOTAL_DAYS - 7],
        type: 'large_move',
        message: '合成样例：荣耀 Magic6 256G 小花出现单日 +32% 大幅变价。'
      },
      {
        date: END_DATE,
        type: 'large_move',
        message: '合成样例：两款 SKU 单日变化超过 ±30%，仅统计隔离，不修改原始报价。'
      },
      {
        date: END_DATE,
        type: 'mapping',
        message: '合成样例：小米 14 256G 靓机/小花/大花长期同价，进入成色映射复核。'
      }
    );

    return {
      meta: {
        name: '价脉 Price Pulse · 平台竞拍参考价监控',
        version: DATA_VERSION,
        generatedAt: '2026-12-14T09:00:00+08:00',
        latestDate: END_DATE,
        earliestDate: dates[0],
        totalDays: TOTAL_DAYS,
        dataMode: 'synthetic-demo',
        disclaimer: '平台竞拍参考价 · 非成交价 · 不代表全行业成交价',
        note: '全部数据由固定算法合成，仅用于交互与口径验证，不代表任何真实业务报价。'
      },
      catalog: CATALOG,
      memories: MEMORIES,
      conditions: CONDITIONS,
      dates,
      rows,
      warnings
    };
  }

  window.PricePulseData = buildDemoDataset();
})();
