(function () {
  'use strict';

  const CONDITIONS = ['靓机', '小花', '大花', '外爆', '内爆'];
  const CONDITION_INDEX = Object.fromEntries(CONDITIONS.map((item, index) => [item, index]));
  const QUALITY_META = {
    complete: { label: '完整', tone: 'good', description: '行数达到近期最高覆盖的 90% 以上' },
    warning: { label: '覆盖偏低', tone: 'warn', description: '行数处于近期最高覆盖的 75%–90%' },
    partial: { label: '部分覆盖', tone: 'danger', description: '行数低于近期最高覆盖的 75%，缺失 SKU 不参与涨跌' },
    invalid: { label: '已阻断', tone: 'danger', description: '存在冲突价格或关键字段错误，整日隔离' },
    failed: { label: '拉取失败', tone: 'danger', description: '保留上一成功快照并记录失败原因' }
  };

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function toPrice(value) {
    if (value === null || value === undefined || value === '') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  function isPositive(value) {
    return isFiniteNumber(value) && value > 0;
  }

  function sum(values) {
    return values.reduce((total, value) => total + value, 0);
  }

  function median(values) {
    const list = values.filter(isFiniteNumber).slice().sort((a, b) => a - b);
    if (!list.length) return null;
    const middle = Math.floor(list.length / 2);
    if (list.length % 2 === 1) return list[middle];
    return (list[middle - 1] + list[middle]) / 2;
  }

  function quantile(values, ratio) {
    const list = values.filter(isFiniteNumber).slice().sort((a, b) => a - b);
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    const position = (list.length - 1) * ratio;
    const base = Math.floor(position);
    const rest = position - base;
    if (base + 1 >= list.length) return list[base];
    return list[base] + (list[base + 1] - list[base]) * rest;
  }

  function pct(value, digits = 2) {
    if (!isFiniteNumber(value)) return '—';
    return `${(value * 100).toFixed(digits)}%`;
  }

  function signedPct(value, digits = 2) {
    if (!isFiniteNumber(value)) return '—';
    const prefix = value > 0 ? '+' : '';
    return `${prefix}${(value * 100).toFixed(digits)}%`;
  }

  function currency(value) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
    const numeric = Number(value);
    if (numeric === 0) return '零价/未报';
    return `¥${Math.round(numeric).toLocaleString('zh-CN')}`;
  }

  function signedCurrency(value) {
    if (!Number.isFinite(Number(value))) return '—';
    const numeric = Number(value);
    const prefix = numeric > 0 ? '+' : '';
    return `${prefix}¥${Math.round(numeric).toLocaleString('zh-CN')}`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function fullModelName(brand, modelName) {
    const brandText = String(brand || '').trim();
    const modelText = String(modelName || '').trim();
    if (!brandText) return modelText;
    if (!modelText) return brandText;
    if (modelText.toLowerCase().startsWith(brandText.toLowerCase())) return modelText;
    return `${brandText} ${modelText}`;
  }

  function safeNumberText(value, digits = 2) {
    return isFiniteNumber(value) ? value.toFixed(digits) : '—';
  }

  function skuKey(row) {
    return `${row.model_id}|${row.memory_id}|${row.condition}`;
  }

  function uniqueKey(row) {
    return `${row.business_date}|${row.model_id}|${row.memory_id}|${row.condition}`;
  }

  function createIndex(inputRows) {
    const rows = [];
    const byDate = new Map();
    const conflictsByDate = new Map();
    const models = new Map();
    const memoryLabels = new Map();

    inputRows.forEach((source) => {
      if (!source || !source.business_date || !source.model_id || !source.memory_id) return;
      if (!CONDITIONS.includes(source.condition)) return;
      const normalizedPrice = toPrice(source.market_price);
      if (normalizedPrice !== null && normalizedPrice < 0) return;

      const row = {
        business_date: String(source.business_date),
        model_id: String(source.model_id),
        model_name: String(source.model_name || source.model_id),
        brand: String(source.brand || '未分类'),
        memory_id: String(source.memory_id),
        memory: String(source.memory || `内存 ${source.memory_id}`),
        condition: String(source.condition),
        market_price: normalizedPrice,
        quote_source: String(source.quote_source || '客户基础数据'),
        batch_id: String(source.batch_id || `B-${String(source.business_date).replaceAll('-', '')}-01`),
        data_version: String(source.data_version || 'PP-DEMO')
      };

      if (!byDate.has(row.business_date)) byDate.set(row.business_date, new Map());
      const dateMap = byDate.get(row.business_date);
      const key = skuKey(row);
      if (dateMap.has(key)) {
        const previous = dateMap.get(key);
        const samePrice =
          previous.market_price === row.market_price ||
          (previous.market_price !== null && row.market_price !== null &&
            Math.abs(previous.market_price - row.market_price) < 1e-9);
        if (!samePrice) {
          if (!conflictsByDate.has(row.business_date)) conflictsByDate.set(row.business_date, []);
          conflictsByDate.get(row.business_date).push({
            key,
            model_id: row.model_id,
            memory_id: row.memory_id,
            condition: row.condition,
            prices: [previous.market_price, row.market_price]
          });
        }
        return;
      }

      dateMap.set(key, row);
      rows.push(row);
      if (!models.has(row.model_id)) {
        models.set(row.model_id, {
          id: row.model_id,
          name: row.model_name,
          brand: row.brand
        });
      }
      memoryLabels.set(row.memory_id, row.memory);
    });

    const dates = Array.from(byDate.keys()).sort();
    const counts = dates.map((date) => (conflictsByDate.has(date) ? 0 : byDate.get(date).size));
    const baseline = Math.max(1, ...counts);
    const qualityByDate = new Map();

    dates.forEach((date) => {
      const dateRows = Array.from(byDate.get(date).values());
      const conflict = conflictsByDate.get(date);
      const totalKeys = dateRows.length;
      const validCount = dateRows.filter((row) => isPositive(row.market_price)).length;
      const zeroCount = dateRows.filter((row) => row.market_price === 0).length;
      const missingPriceCount = dateRows.filter((row) => row.market_price === null).length;
      const missingMemory = dateRows.filter((row) => /^内存\s/.test(row.memory)).length;
      const coverage = conflict ? 0 : Math.min(1, totalKeys / baseline);
      let status = 'complete';
      if (conflict) status = 'invalid';
      else if (coverage < 0.75) status = 'partial';
      else if (coverage < 0.9) status = 'warning';

      qualityByDate.set(date, {
        business_date: date,
        batch_id: dateRows[0]?.batch_id || `B-${date.replaceAll('-', '')}-01`,
        total_keys: totalKeys,
        valid_count: validCount,
        zero_count: zeroCount,
        missing_price_count: missingPriceCount,
        missing_memory_count: missingMemory,
        valid_rate: totalKeys ? validCount / totalKeys : null,
        coverage,
        quality_status: status,
        updated_at: `${date}T05:10:00+08:00`,
        conflict_count: conflict ? conflict.length : 0
      });
    });

    return {
      rows,
      byDate,
      dates,
      models,
      memoryLabels,
      conflictsByDate,
      baseline,
      qualityByDate
    };
  }

  function filterDateMaps(index, options = {}) {
    const { condition = 'all', modelSet = null } = options;
    const filtered = new Map();
    index.dates.forEach((date) => {
      const source = index.byDate.get(date);
      const target = new Map();
      source.forEach((row, key) => {
        if (condition !== 'all' && row.condition !== condition) return;
        if (modelSet && !modelSet.has(row.model_id)) return;
        target.set(key, row);
      });
      filtered.set(date, target);
    });
    return filtered;
  }

  function computeSeries(index, dateMaps) {
    const output = [];
    let previousMap = null;
    let robustIndex = 100;
    let rawIndex = 100;

    index.dates.forEach((date, dateIndex) => {
      const currentMap = dateMaps.get(date) || new Map();
      const totalKeys = currentMap.size;
      const validCount = Array.from(currentMap.values()).filter((row) => isPositive(row.market_price)).length;
      const zeroCount = Array.from(currentMap.values())
        .filter((row) => row.market_price === null || row.market_price === 0).length;

      let up = 0;
      let down = 0;
      let flat = 0;
      let comparable = 0;
      let largeCount = 0;
      let matchCount = 0;
      const robustReturns = [];
      const rawReturns = [];

      if (previousMap) {
        currentMap.forEach((row, key) => {
          const previous = previousMap.get(key);
          if (!previous) return;
          if (!isPositive(row.market_price) || !isPositive(previous.market_price)) return;
          comparable += 1;
          matchCount += 1;
          const change = row.market_price / previous.market_price - 1;
          if (change > 0) up += 1;
          else if (change < 0) down += 1;
          else flat += 1;

          const isLarge = Math.abs(change) > 0.3;
          if (isLarge) largeCount += 1;
          if (change !== 0) {
            rawReturns.push(change);
            if (!isLarge) robustReturns.push(change);
          }
        });
      }

      const hasComparable = comparable > 0;
      const dailyRobust = dateIndex === 0 || !hasComparable
        ? null
        : (robustReturns.length ? median(robustReturns) : 0);
      const dailyRaw = dateIndex === 0 || !hasComparable
        ? null
        : (rawReturns.length ? median(rawReturns) : 0);

      if (dateIndex > 0) {
        robustIndex *= 1 + (dailyRobust || 0);
        rawIndex *= 1 + (dailyRaw || 0);
      }

      output.push({
        date,
        date_index: dateIndex,
        total_keys: totalKeys,
        valid_count: validCount,
        zero_or_missing: zeroCount,
        valid_rate: totalKeys ? validCount / totalKeys : null,
        up,
        down,
        flat,
        comparable,
        large_count: largeCount,
        large_rate: hasComparable ? largeCount / comparable : null,
        daily_robust_change: dailyRobust,
        daily_raw_change: dailyRaw,
        robust_index: robustIndex,
        raw_index: rawIndex,
        matched_keys: matchCount,
        quality_status: index.qualityByDate.get(date)?.quality_status || 'pending'
      });

      previousMap = currentMap;
    });

    return output;
  }

  function selectFocusModelIds(index, limit = 10) {
    const latestDate = index.dates[index.dates.length - 1];
    const latestMap = index.byDate.get(latestDate) || new Map();
    const bestByModel = new Map();
    latestMap.forEach((row) => {
      if (row.condition !== '靓机' || !isPositive(row.market_price)) return;
      const current = bestByModel.get(row.model_id) || 0;
      if (row.market_price > current) bestByModel.set(row.model_id, row.market_price);
    });
    return Array.from(bestByModel.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([modelId]) => modelId);
  }

  function intervalStatsFromDateMaps(dateMaps, dateList) {
    const grouped = new Map();
    dateList.forEach((date) => {
      const map = dateMaps.get(date);
      if (!map) return;
      map.forEach((row, key) => {
        if (!isPositive(row.market_price)) return;
        if (!grouped.has(key)) {
          grouped.set(key, {
            first_price: row.market_price,
            last_price: row.market_price,
            valid_days: 1,
            model_id: row.model_id,
            brand: row.brand
          });
        } else {
          const item = grouped.get(key);
          item.last_price = row.market_price;
          item.valid_days += 1;
        }
      });
    });

    let comparable = 0;
    let flat = 0;
    let up = 0;
    let down = 0;
    let largeInterval = 0;
    const validChanges = [];
    const coverageRates = [];

    grouped.forEach((item) => {
      coverageRates.push(item.valid_days / Math.max(1, dateList.length));
      if (item.valid_days < 2) return;
      comparable += 1;
      const change = item.last_price / item.first_price - 1;
      if (Math.abs(change) > 0.3) {
        largeInterval += 1;
        return;
      }
      if (change === 0) {
        flat += 1;
        return;
      }
      validChanges.push(change);
      if (change > 0) up += 1;
      else down += 1;
    });

    const status = comparable < 5 ? '样本不足' : validChanges.length < 5 ? '少动' : '有效';
    return {
      comparable,
      changed: validChanges.length,
      flat,
      up,
      down,
      large_interval: largeInterval,
      median_change: validChanges.length ? median(validChanges) : null,
      down_ratio: comparable ? down / comparable : null,
      coverage_rate: median(coverageRates),
      sample_status: status
    };
  }

  function computeBrandStats(index, options) {
    const { condition, startDate, endDate, modelSet } = options;
    const datesInWindow = index.dates.filter((date) => date >= startDate && date <= endDate);
    const previousDate = index.dates[index.dates.indexOf(endDate) - 1] || null;
    const dateMaps = filterDateMaps(index, {
      condition: condition === 'all' ? 'all' : condition,
      modelSet
    });
    const brandNames = Array.from(new Set(index.rows.map((row) => row.brand)));

    const stats = brandNames.map((brand) => {
      const brandMaps = new Map();
      datesInWindow.forEach((date) => {
        const source = dateMaps.get(date) || new Map();
        const target = new Map();
        source.forEach((row, key) => {
          if (row.brand === brand) target.set(key, row);
        });
        brandMaps.set(date, target);
      });

      const interval = intervalStatsFromDateMaps(brandMaps, datesInWindow);

      const currentMap = brandMaps.get(endDate) || new Map();
      const previousMap = previousDate ? (brandMaps.get(previousDate) || new Map()) : new Map();
      let dayUp = 0;
      let dayDown = 0;
      let dayFlat = 0;
      let dayComparable = 0;
      let dayLarge = 0;
      const dayChanges = [];

      currentMap.forEach((row, key) => {
        const previous = previousMap.get(key);
        if (!previous || !isPositive(row.market_price) || !isPositive(previous.market_price)) return;
        dayComparable += 1;
        const change = row.market_price / previous.market_price - 1;
        if (Math.abs(change) > 0.3) {
          dayLarge += 1;
          return;
        }
        if (change > 0) dayUp += 1;
        else if (change < 0) dayDown += 1;
        else dayFlat += 1;
        if (change !== 0) dayChanges.push(change);
      });

      const dayStatus = dayComparable < 5 ? '样本不足' : dayChanges.length < 5 ? '少动' : '有效';

      return {
        brand,
        ...interval,
        day_comparable: dayComparable,
        day_up: dayUp,
        day_down: dayDown,
        day_flat: dayFlat,
        day_large: dayLarge,
        day_median_change: dayChanges.length ? median(dayChanges) : null,
        day_status: dayStatus
      };
    });

    stats.sort((a, b) => {
      if (a.sample_status === '有效' && b.sample_status !== '有效') return -1;
      if (a.sample_status !== '有效' && b.sample_status === '有效') return 1;
      return (b.median_change ?? -999) - (a.median_change ?? -999);
    });

    return stats;
  }

  function computePeriodMatrix(index, options) {
    const { condition, endDate, modelSet } = options;
    const periods = [7, 15, 30, 90];
    const endIndex = index.dates.indexOf(endDate);
    const brandNames = Array.from(new Set(index.rows.map((row) => row.brand)));
    const dateMaps = filterDateMaps(index, {
      condition: condition === 'all' ? 'all' : condition,
      modelSet
    });

    return {
      periods,
      rows: brandNames.map((brand) => {
        const cells = periods.map((days) => {
          const startIndex = Math.max(0, endIndex - days + 1);
          const dateList = index.dates.slice(startIndex, endIndex + 1);
          const brandMaps = new Map();
          dateList.forEach((date) => {
            const source = dateMaps.get(date) || new Map();
            const target = new Map();
            source.forEach((row, key) => {
              if (row.brand === brand) target.set(key, row);
            });
            brandMaps.set(date, target);
          });
          return {
            days,
            ...intervalStatsFromDateMaps(brandMaps, dateList)
          };
        });

        const validCells = cells.filter((cell) => cell.sample_status === '有效' && isFiniteNumber(cell.median_change));
        let signal = '证据有限';
        if (validCells.length >= 3) {
          const signs = validCells.map((cell) => Math.sign(cell.median_change));
          if (signs.every((sign) => sign > 0)) signal = '一致上涨';
          else if (signs.every((sign) => sign < 0)) signal = '一致下跌';
          else {
            const short = cells.find((cell) => cell.days === 7);
            const long = cells.find((cell) => cell.days === 30 || cell.days === 90);
            if (short?.median_change != null && long?.median_change != null) {
              if (short.median_change > 0 && long.median_change < 0) signal = '短涨长跌';
              else if (short.median_change < 0 && long.median_change > 0) signal = '短跌长涨';
              else signal = '方向分化';
            } else {
              signal = '方向分化';
            }
          }
        }

        return { brand, cells, signal };
      })
    };
  }

  function computeHeatmap(index, options) {
    const { startDate, endDate, modelSet } = options;
    const datesInWindow = index.dates.filter((date) => date >= startDate && date <= endDate);
    const brandNames = Array.from(new Set(index.rows.map((row) => row.brand)));

    return brandNames.map((brand) => {
      const cells = CONDITIONS.map((condition) => {
        const maps = new Map();
        datesInWindow.forEach((date) => {
          const source = index.byDate.get(date) || new Map();
          const target = new Map();
          source.forEach((row, key) => {
            if (row.brand !== brand || row.condition !== condition) return;
            if (modelSet && !modelSet.has(row.model_id)) return;
            target.set(key, row);
          });
          maps.set(date, target);
        });
        return { condition, ...intervalStatsFromDateMaps(maps, datesInWindow) };
      });
      return { brand, cells };
    });
  }

  function classifyDailyBucket(change) {
    if (change <= -0.1) return 0;
    if (change <= -0.05) return 1;
    if (change <= -0.03) return 2;
    if (change <= -0.01) return 3;
    if (change < 0.01) return 4;
    if (change < 0.03) return 5;
    if (change < 0.05) return 6;
    if (change < 0.1) return 7;
    return 8;
  }

  const BUCKET_LABELS = ['≤ -10%', '-10% ~ -5%', '-5% ~ -3%', '-3% ~ -1%', '-1% ~ +1%', '+1% ~ +3%', '+3% ~ +5%', '+5% ~ +10%', '> +10%'];
  const PRICE_BANDS = [
    { key: 'lt1500', label: '< ¥1,500', min: 0, max: 1500 },
    { key: '1500-2500', label: '¥1,500–2,499', min: 1500, max: 2500 },
    { key: '2500-3500', label: '¥2,500–3,499', min: 2500, max: 3500 },
    { key: '3500-5000', label: '¥3,500–4,999', min: 3500, max: 5000 },
    { key: '5000-7000', label: '¥5,000–6,999', min: 5000, max: 7000 },
    { key: 'gte7000', label: '≥ ¥7,000', min: 7000, max: Infinity }
  ];

  function computeStructureMetrics(dateMaps, endDate) {
    const current = dateMaps.get(endDate) || new Map();
    const previousDate = Array.from(dateMaps.keys()).sort()[Array.from(dateMaps.keys()).sort().indexOf(endDate) - 1];
    const previous = previousDate ? (dateMaps.get(previousDate) || new Map()) : new Map();
    const bucketCounts = new Array(9).fill(0);
    const bandChanges = PRICE_BANDS.map(() => []);
    let comparable = 0;
    let largeCount = 0;

    current.forEach((row, key) => {
      const prev = previous.get(key);
      if (!prev || !isPositive(row.market_price) || !isPositive(prev.market_price)) return;
      comparable += 1;
      const change = row.market_price / prev.market_price - 1;
      if (Math.abs(change) > 0.3) {
        largeCount += 1;
        return;
      }
      bucketCounts[classifyDailyBucket(change)] += 1;
      const bandIndex = PRICE_BANDS.findIndex(
        (band) => row.market_price >= band.min && row.market_price < band.max
      );
      if (bandIndex >= 0) bandChanges[bandIndex].push(change);
    });

    const distribution = BUCKET_LABELS.map((label, index) => ({
      label,
      count: bucketCounts[index],
      ratio: comparable ? bucketCounts[index] / comparable : null
    }));

    const bands = PRICE_BANDS.map((band, index) => ({
      ...band,
      count: bandChanges[index].length,
      median_change: bandChanges[index].length ? median(bandChanges[index]) : null,
      status: bandChanges[index].length < 5
        ? '样本不足'
        : null
    }));

    const eligible = bands
      .filter((band) => band.count >= 5 && isFiniteNumber(band.median_change))
      .sort((a, b) => a.median_change - b.median_change);
    if (eligible.length) {
      eligible[0].status = '承压';
      eligible[eligible.length - 1].status = '走强';
    }

    return {
      comparable,
      large_count: largeCount,
      distribution,
      bands
    };
  }

  function representativeMemoryForModel(index, modelId, options) {
    const { condition = 'all', modelSet = null, endDate, startDate } = options;
    const windowDates = index.dates.filter((date) => date >= startDate && date <= endDate);
    const latestMap = index.byDate.get(endDate) || new Map();
    const memories = new Map();

    index.rows.forEach((row) => {
      if (row.model_id !== modelId) return;
      if (modelSet && !modelSet.has(row.model_id)) return;
      if (condition !== 'all' && row.condition !== condition) return;
      if (!memories.has(row.memory_id)) {
        memories.set(row.memory_id, {
          memory_id: row.memory_id,
          memory: row.memory,
          latest_conditions: 0,
          window_valid: 0,
          latest_max_price: 0
        });
      }
    });

    windowDates.forEach((date) => {
      const map = index.byDate.get(date) || new Map();
      map.forEach((row) => {
        if (row.model_id !== modelId) return;
        if (condition !== 'all' && row.condition !== condition) return;
        if (!memories.has(row.memory_id)) return;
        if (!isPositive(row.market_price)) return;
        const item = memories.get(row.memory_id);
        item.window_valid += 1;
      });
    });

    latestMap.forEach((row) => {
      if (row.model_id !== modelId) return;
      if (condition !== 'all' && row.condition !== condition) return;
      if (!isPositive(row.market_price)) return;
      const item = memories.get(row.memory_id);
      if (!item) return;
      item.latest_conditions += 1;
      item.latest_max_price = Math.max(item.latest_max_price, row.market_price);
      item.memory = row.memory;
    });

    const sorted = Array.from(memories.values()).sort((a, b) => {
      if (b.latest_conditions !== a.latest_conditions) return b.latest_conditions - a.latest_conditions;
      if (b.window_valid !== a.window_valid) return b.window_valid - a.window_valid;
      if (b.latest_max_price !== a.latest_max_price) return b.latest_max_price - a.latest_max_price;
      return a.memory_id.localeCompare(b.memory_id);
    });

    return sorted[0] || null;
  }

  function computeModels(index, options) {
    const { date, windowDays, condition, modelSet, scope } = options;
    const endIndex = index.dates.indexOf(date);
    const startDate = index.dates[Math.max(0, endIndex - windowDays + 1)];
    const endDate = date;
    const previousDate = index.dates[endIndex - 1] || null;
    const latestMap = index.byDate.get(endDate) || new Map();
    const previousMap = previousDate ? (index.byDate.get(previousDate) || new Map()) : new Map();
    const windowDates = index.dates.slice(Math.max(0, endIndex - windowDays + 1), endIndex + 1);
    const models = [];

    index.models.forEach((meta) => {
      if (modelSet && !modelSet.has(meta.id)) return;
      const memory = representativeMemoryForModel(index, meta.id, {
        condition,
        modelSet,
        endDate,
        startDate
      });
      if (!memory) return;

      let observedCondition = condition;
      if (observedCondition === 'all') {
        const preferred = CONDITIONS.find((item) => {
          const row = latestMap.get(`${meta.id}|${memory.memory_id}|${item}`);
          return row && isPositive(row.market_price);
        });
        observedCondition = preferred || '靓机';
      }

      const key = `${meta.id}|${memory.memory_id}|${observedCondition}`;
      const currentRow = latestMap.get(key);
      const previousRow = previousMap.get(key);
      const currentPrice = currentRow && isPositive(currentRow.market_price) ? currentRow.market_price : null;
      if (currentPrice === null) {
        if (scope !== 'all') return;
      }
      const previousPrice = previousRow && isPositive(previousRow.market_price) ? previousRow.market_price : null;
      const dayChange = currentPrice !== null && previousPrice !== null
        ? currentPrice / previousPrice - 1
        : null;

      const windowPrices = [];
      windowDates.forEach((windowDate) => {
        const row = (index.byDate.get(windowDate) || new Map()).get(key);
        if (row && isPositive(row.market_price)) windowPrices.push({ date: windowDate, price: row.market_price });
      });
      const validDays = windowPrices.length;
      const windowChange = validDays >= 2
        ? windowPrices[windowPrices.length - 1].price / windowPrices[0].price - 1
        : null;
      const coverage = validDays / Math.max(1, windowDates.length);

      let status = '价格平稳';
      if (currentPrice === null) status = '当日无报价';
      else if (dayChange !== null && Math.abs(dayChange) > 0.3) status = '单日大幅变价';
      else if (windowChange !== null && Math.abs(windowChange) > 0.3) status = '区间大幅变价';
      else if (dayChange !== null && Math.abs(dayChange) >= 0.05) status = '重点异动';
      else if (dayChange !== null && Math.abs(dayChange) >= 0.02) status = '持续观察';

      const samePrice =
        [CONDITIONS[0], CONDITIONS[1], CONDITIONS[2]].every((conditionName) => {
          const row = latestMap.get(`${meta.id}|${memory.memory_id}|${conditionName}`);
          return row && isPositive(row.market_price);
        }) &&
        (() => {
          const prices = [CONDITIONS[0], CONDITIONS[1], CONDITIONS[2]].map(
            (conditionName) => latestMap.get(`${meta.id}|${memory.memory_id}|${conditionName}`).market_price
          );
          return prices[0] === prices[1] && prices[1] === prices[2];
        })();

      const effectiveVolatility = dayChange === null || currentPrice === null
        ? -1
        : Math.abs(dayChange) * Math.log10(currentPrice + 10);

      models.push({
        model_id: meta.id,
        model_name: meta.name,
        brand: meta.brand,
        memory_id: memory.memory_id,
        memory: memory.memory,
        condition: observedCondition,
        current_price: currentPrice,
        previous_price: previousPrice,
        day_change: dayChange,
        window_change: windowChange,
        valid_days: validDays,
        window_days: windowDates.length,
        coverage,
        status,
        same_price_warning: samePrice,
        effective_volatility: effectiveVolatility,
        price_rank: 0
      });
    });

    const ranked = models.slice().sort((a, b) => (b.current_price ?? -1) - (a.current_price ?? -1));
    ranked.forEach((item, indexValue) => {
      const target = models.find((model) => model.model_id === item.model_id);
      if (target) target.price_rank = indexValue + 1;
    });

    return {
      models,
      excluded_count: scope === 'all' ? models.filter((item) => item.current_price === null).length : 0
    };
  }

  function computeConditionSpread(index, options) {
    const { date, windowDays, modelSet } = options;
    const endIndex = index.dates.indexOf(date);
    const windowDates = index.dates.slice(Math.max(0, endIndex - windowDays + 1), endIndex + 1);
    const latestMap = index.byDate.get(date) || new Map();
    const startDate = windowDates[0];
    const targetConditions = ['小花', '大花', '外爆', '内爆'];
    const summary = Object.fromEntries(targetConditions.map((condition) => [
      condition,
      { comparable: 0, same: 0, inversion: 0, diffs: [], discounts: [], spreads: [] }
    ]));
    let samePriceModels = [];

    index.models.forEach((meta) => {
      if (modelSet && !modelSet.has(meta.id)) return;
      const memory = representativeMemoryForModel(index, meta.id, {
        condition: 'all',
        modelSet,
        endDate: date,
        startDate
      });
      if (!memory) return;
      const baseRow = latestMap.get(`${meta.id}|${memory.memory_id}|靓机`);
      const basePrice = baseRow && isPositive(baseRow.market_price) ? baseRow.market_price : null;

      if (basePrice !== null) {
        targetConditions.forEach((condition) => {
          const row = latestMap.get(`${meta.id}|${memory.memory_id}|${condition}`);
          if (!row || !isPositive(row.market_price)) return;
          const item = summary[condition];
          item.comparable += 1;
          if (row.market_price === basePrice) {
            item.same += 1;
            return;
          }
          if (row.market_price > basePrice) item.inversion += 1;
          const diff = row.market_price - basePrice;
          item.diffs.push(diff);
          item.discounts.push(row.market_price / basePrice - 1);
          item.spreads.push(row.market_price);
        });
      }

      const completeSequenceEqual = windowDates.length >= 2 && windowDates.every((windowDate) => {
        const map = index.byDate.get(windowDate) || new Map();
        const prices = ['靓机', '小花', '大花'].map((condition) => {
          const row = map.get(`${meta.id}|${memory.memory_id}|${condition}`);
          return row && isPositive(row.market_price) ? row.market_price : null;
        });
        return prices.every((price) => price !== null) &&
          prices[0] === prices[1] && prices[1] === prices[2];
      });
      if (completeSequenceEqual) {
        samePriceModels.push({
          model_id: meta.id,
          model_name: meta.name,
          brand: meta.brand,
          memory_id: memory.memory_id,
          memory: memory.memory
        });
      }
    });

    const rows = targetConditions.map((condition) => {
      const item = summary[condition];
      const nonEqual = item.comparable - item.same;
      return {
        condition,
        comparable: item.comparable,
        same: item.same,
        inversion: item.inversion,
        non_equal: nonEqual,
        same_ratio: item.comparable ? item.same / item.comparable : null,
        median_spread: item.diffs.length ? median(item.diffs) : null,
        median_discount: item.discounts.length ? median(item.discounts) : null
      };
    });

    const priced = rows
      .filter((row) => row.non_equal > 0 && isFiniteNumber(row.median_discount))
      .sort((a, b) => a.median_discount - b.median_discount);
    const inversions = rows.filter((row) => row.inversion > 0).sort((a, b) => b.inversion - a.inversion);

    return {
      rows,
      same_price_models: samePriceModels,
      deepest_discount: priced[0] || null,
      max_inversion: inversions[0] || null
    };
  }

  function buildMarketView(index, inputOptions = {}) {
    const latestDate = index.dates[index.dates.length - 1];
    const date = index.dates.includes(inputOptions.date) ? inputOptions.date : latestDate;
    const windowDays = [7, 15, 30, 90].includes(Number(inputOptions.windowDays))
      ? Number(inputOptions.windowDays)
      : 15;
    const condition = CONDITIONS.includes(inputOptions.condition) ? inputOptions.condition : 'all';
    const scope = inputOptions.scope === 'focus' ? 'focus' : 'all';
    const focusModelIds = selectFocusModelIds(index, Math.min(10, index.models.size));
    const modelSet = scope === 'focus' ? new Set(focusModelIds) : null;

    const dateMaps = filterDateMaps(index, { condition, modelSet });
    const series = computeSeries(index, dateMaps);
    const endIndex = index.dates.indexOf(date);
    const startIndex = Math.max(0, endIndex - windowDays + 1);
    const startDate = index.dates[startIndex];
    const windowSeries = series.slice(startIndex, endIndex + 1);
    const baseRobust = windowSeries[0]?.robust_index || 100;
    const baseRaw = windowSeries[0]?.raw_index || 100;
    const normalizedSeries = windowSeries.map((item) => ({
      ...item,
      robust_window_index: (item.robust_index / baseRobust) * 100,
      raw_window_index: (item.raw_index / baseRaw) * 100
    }));
    const currentSeries = normalizedSeries[normalizedSeries.length - 1];
    const unnormalizedCurrent = series[endIndex];
    const previousDate = index.dates[endIndex - 1] || null;
    const previousMap = previousDate
      ? (index.byDate.get(previousDate) || new Map())
      : new Map();
    const currentDateMap = dateMaps.get(date) || new Map();
    const previousFilteredMap = previousDate
      ? (dateMaps.get(previousDate) || new Map())
      : new Map();
    const currentBatchQuality = index.qualityByDate.get(date);

    let matchCount = 0;
    if (previousDate) {
      currentDateMap.forEach((row, key) => {
        const previous = previousFilteredMap.get(key);
        if (previous && isPositive(row.market_price) && isPositive(previous.market_price)) {
          matchCount += 1;
        }
      });
    }
    const latestTwoDayMatch = previousDate && currentSeries
      ? matchCount / Math.max(1, currentDateMap.size, previousFilteredMap.size)
      : 1;

    const brandStats = computeBrandStats(index, {
      condition,
      startDate,
      endDate: date,
      modelSet
    });
    const periodMatrix = computePeriodMatrix(index, {
      condition,
      endDate: date,
      modelSet
    });
    const heatmap = computeHeatmap(index, {
      startDate,
      endDate: date,
      modelSet
    });
    const modelResult = computeModels(index, {
      date,
      windowDays,
      condition,
      modelSet,
      scope
    });
    const conditionSpread = computeConditionSpread(index, {
      date,
      windowDays,
      modelSet
    });
    const structure = computeStructureMetrics(dateMaps, date);

    const brandsWithDay = brandStats.filter((item) => item.day_status === '有效' && isFiniteNumber(item.day_median_change));
    const strongestBrand = brandsWithDay.slice().sort((a, b) => b.day_median_change - a.day_median_change)[0] || null;
    const weakestBrand = brandsWithDay.slice().sort((a, b) => a.day_median_change - b.day_median_change)[0] || null;
    const nonLargeModels = modelResult.models.filter(
      (item) => item.day_change !== null && Math.abs(item.day_change) <= 0.3
    );
    const maxMover = nonLargeModels.slice().sort((a, b) => Math.abs(b.day_change) - Math.abs(a.day_change))[0] || null;

    return {
      options: {
        date,
        windowDays,
        condition,
        scope,
        focusModelIds,
        modelSet
      },
      latestDate,
      date,
      windowDays,
      startDate,
      endDate: date,
      condition,
      scope,
      focusModelIds,
      startIndex,
      endIndex,
      series: normalizedSeries,
      allSeries: series,
      current: {
        date,
        robust_index: currentSeries?.robust_window_index ?? null,
        raw_index: currentSeries?.raw_window_index ?? null,
        robust_day_change: unnormalizedCurrent?.daily_robust_change ?? null,
        raw_day_change: unnormalizedCurrent?.daily_raw_change ?? null,
        robust_cumulative: currentSeries ? currentSeries.robust_window_index / 100 - 1 : null,
        raw_cumulative: currentSeries ? currentSeries.raw_window_index / 100 - 1 : null,
        up: currentSeries?.up ?? 0,
        down: currentSeries?.down ?? 0,
        flat: currentSeries?.flat ?? 0,
        comparable: currentSeries?.comparable ?? 0,
        large_count: currentSeries?.large_count ?? 0,
        large_rate: currentSeries?.large_rate ?? null,
        total_keys: currentSeries?.total_keys ?? 0,
        valid_count: currentSeries?.valid_count ?? 0,
        valid_rate: currentSeries?.valid_rate ?? null,
        zero_or_missing: currentSeries?.zero_or_missing ?? 0,
        latest_two_day_match: latestTwoDayMatch,
        quality_status: currentBatchQuality?.quality_status || 'pending',
        batch_id: currentBatchQuality?.batch_id || '—'
      },
      quality: currentBatchQuality,
      brands: brandStats,
      periodMatrix,
      heatmap,
      models: modelResult.models,
      excluded_models: modelResult.excluded_count,
      conditionSpread,
      structure,
      briefContext: {
        strongestBrand,
        weakestBrand,
        maxMover
      }
    };
  }

  function buildModelDetail(index, inputOptions = {}) {
    const latestDate = index.dates[index.dates.length - 1];
    const date = index.dates.includes(inputOptions.date) ? inputOptions.date : latestDate;
    const windowDays = [7, 15, 30, 90].includes(Number(inputOptions.windowDays))
      ? Number(inputOptions.windowDays)
      : 15;
    const modelMeta = index.models.get(inputOptions.modelId);
    if (!modelMeta) return null;

    const endIndex = index.dates.indexOf(date);
    const windowStart = index.dates[Math.max(0, endIndex - windowDays + 1)];
    const memories = new Map();
    index.rows.forEach((row) => {
      if (row.model_id === modelMeta.id) memories.set(row.memory_id, row.memory);
    });
    const memoryIds = Array.from(memories.keys()).sort();
    let memoryId = inputOptions.memoryId;
    if (!memoryIds.includes(memoryId)) {
      const representative = representativeMemoryForModel(index, modelMeta.id, {
        condition: 'all',
        endDate: date,
        startDate: windowStart
      });
      memoryId = representative?.memory_id || memoryIds[0];
    }
    const latestMap = index.byDate.get(date) || new Map();
    let condition = CONDITIONS.includes(inputOptions.condition) ? inputOptions.condition : null;
    if (!condition) {
      condition = CONDITIONS.find((item) => {
        const row = latestMap.get(`${modelMeta.id}|${memoryId}|${item}`);
        return row && isPositive(row.market_price);
      }) || '靓机';
    }

    const key = `${modelMeta.id}|${memoryId}|${condition}`;
    const previousDate = index.dates[endIndex - 1] || null;
    const previousMap = previousDate ? (index.byDate.get(previousDate) || new Map()) : new Map();
    const currentRow = latestMap.get(key);
    const previousRow = previousMap.get(key);
    const currentPrice = currentRow?.market_price ?? null;
    const previousPrice = previousRow?.market_price ?? null;
    const dayChange = isPositive(currentPrice) && isPositive(previousPrice)
      ? currentPrice / previousPrice - 1
      : null;

    const historyDates = index.dates.slice(Math.max(0, endIndex - 29), endIndex + 1);
    let historyPrevious = null;
    const history = historyDates.map((historyDate) => {
      const row = (index.byDate.get(historyDate) || new Map()).get(key);
      const price = row && isPositive(row.market_price) ? row.market_price : null;
      const change = price !== null && historyPrevious !== null ? price / historyPrevious - 1 : null;
      const isLarge = change !== null && Math.abs(change) > 0.3;
      if (price !== null) historyPrevious = price;
      return { date: historyDate, price, change, large: isLarge };
    });

    const validSamples = history.filter((item) => item.price !== null && !item.large).map((item) => item.price);
    const rawPositive = history.filter((item) => item.price !== null).map((item) => item.price);
    const median30 = median(validSamples);
    const p25 = quantile(validSamples, 0.25);
    const p75 = quantile(validSamples, 0.75);
    const amplitude = isPositive(median30) && validSamples.length
      ? (Math.max(...validSamples) - Math.min(...validSamples)) / median30
      : null;
    let position = '波动区间不足';
    if (isPositive(currentPrice) && isFiniteNumber(p25) && isFiniteNumber(p75)) {
      if (currentPrice <= p25) position = '低位';
      else if (currentPrice >= p75) position = '高位';
      else position = '区间内';
    }

    const windowDates = index.dates.slice(Math.max(0, endIndex - windowDays + 1), endIndex + 1);
    const windowPrices = windowDates.map((windowDate) => {
      const row = (index.byDate.get(windowDate) || new Map()).get(key);
      return row && isPositive(row.market_price) ? { date: windowDate, price: row.market_price } : null;
    }).filter(Boolean);
    const windowChange = windowPrices.length >= 2
      ? windowPrices[windowPrices.length - 1].price / windowPrices[0].price - 1
      : null;
    const windowLargeCount = windowDates.reduce((count, windowDate, indexValue) => {
      const row = (index.byDate.get(windowDate) || new Map()).get(key);
      if (!row || !isPositive(row.market_price)) return count;
      const previousWindowDate = windowDates[indexValue - 1];
      if (!previousWindowDate) return count;
      const previousRow = (index.byDate.get(previousWindowDate) || new Map()).get(key);
      if (!previousRow || !isPositive(previousRow.market_price)) return count;
      return Math.abs(row.market_price / previousRow.market_price - 1) > 0.3 ? count + 1 : count;
    }, 0);

    const matrix = memoryIds.map((itemMemoryId) => ({
      memory_id: itemMemoryId,
      memory: memories.get(itemMemoryId),
      cells: CONDITIONS.map((itemCondition) => {
        const itemKey = `${modelMeta.id}|${itemMemoryId}|${itemCondition}`;
        const row = latestMap.get(itemKey);
        const prev = previousMap.get(itemKey);
        const price = row ? row.market_price : null;
        const validPrice = isPositive(price) ? price : null;
        const change = validPrice !== null && prev && isPositive(prev.market_price)
          ? validPrice / prev.market_price - 1
          : null;
        return {
          memory_id: itemMemoryId,
          condition: itemCondition,
          price,
          valid_price: validPrice,
          change,
          large: change !== null && Math.abs(change) > 0.3,
          active: itemMemoryId === memoryId && itemCondition === condition
        };
      })
    }));

    const samePriceWarning = ['靓机', '小花', '大花'].every((itemCondition) => {
      const row = latestMap.get(`${modelMeta.id}|${memoryId}|${itemCondition}`);
      return row && isPositive(row.market_price);
    }) && (() => {
      const prices = ['靓机', '小花', '大花'].map(
        (itemCondition) => latestMap.get(`${modelMeta.id}|${memoryId}|${itemCondition}`).market_price
      );
      return prices[0] === prices[1] && prices[1] === prices[2];
    })();

    return {
      model: modelMeta,
      memoryId,
      memory: memories.get(memoryId),
      condition,
      date,
      windowDays,
      windowStart,
      currentPrice,
      previousPrice,
      dayChange,
      windowChange,
      windowLargeCount,
      windowValidDays: windowPrices.length,
      windowCoverage: windowPrices.length / Math.max(1, windowDates.length),
      history,
      stats30: {
        sample_count: validSamples.length,
        raw_sample_count: rawPositive.length,
        median: median30,
        p25,
        p75,
        amplitude,
        position,
        current_position_pct: currentPrice !== null && p25 !== null && p75 !== null && p75 > p25
          ? (currentPrice - p25) / (p75 - p25)
          : null
      },
      matrix,
      memories: Array.from(memories.entries()).map(([id, memory]) => ({ id, memory })),
      samePriceWarning,
      followKey: `${modelMeta.id}|${memoryId}|${condition}`
    };
  }

  function generateTasks(index, view) {
    const tasks = [];
    const { date, windowDays, condition, scope, modelSet, startDate } = view.options;
    const dateMaps = filterDateMaps(index, { condition, modelSet });
    const currentMap = dateMaps.get(date) || new Map();
    const endIndex = index.dates.indexOf(date);
    const previousDate = index.dates[endIndex - 1];
    const previousMap = previousDate ? (dateMaps.get(previousDate) || new Map()) : new Map();
    const seen = new Set();

    function addTask(task) {
      if (seen.has(task.dedupe_key)) return;
      seen.add(task.dedupe_key);
      tasks.push(task);
    }

    currentMap.forEach((row, key) => {
      const previous = previousMap.get(key);
      if (!previous || !isPositive(row.market_price) || !isPositive(previous.market_price)) return;
      const change = row.market_price / previous.market_price - 1;
      const memoryLabel = row.memory || `内存 ${row.memory_id}`;
      const objectLabel = `${row.model_name} · ${memoryLabel} · ${row.condition}`;
      const baseKey = `${row.model_id}|${row.memory_id}|${row.condition}`;

      if (Math.abs(change) > 0.3) {
        addTask({
          key: `${date}|${windowDays}|${condition}|${scope}|单日大幅变价|${baseKey}`,
          dedupe_key: `single|${baseKey}`,
          priority: 'P0',
          type: '大幅变价观察',
          object: objectLabel,
          evidence: `当前 ${currency(row.market_price)}；上一日 ${currency(previous.market_price)}；变化 ${signedPct(change)}；超过 ±30% 阈值，原始报价保留并统计隔离`,
          default_status: '待观察',
          target: { type: 'model', modelId: row.model_id, memoryId: row.memory_id, condition: row.condition },
          action_hint: '打开机型详情',
          brand: row.brand,
          model_id: row.model_id
        });
      } else if (Math.abs(change) >= 0.05) {
        addTask({
          key: `${date}|${windowDays}|${condition}|${scope}|机型异动|${baseKey}`,
          dedupe_key: `move|${baseKey}`,
          priority: 'P1',
          type: '行情跟进',
          object: objectLabel,
          evidence: `当前 ${currency(row.market_price)}；上一日 ${currency(previous.market_price)}；变化 ${signedPct(change)}；超过 5% 关注阈值`,
          default_status: '待观察',
          target: { type: 'model', modelId: row.model_id, memoryId: row.memory_id, condition: row.condition },
          action_hint: '打开机型详情',
          brand: row.brand,
          model_id: row.model_id
        });
      }
    });

    if (view.current.valid_rate !== null && view.current.valid_rate < 0.9) {
      addTask({
        key: `${date}|${windowDays}|${condition}|${scope}|数据缺口|${date}`,
        dedupe_key: `coverage|${date}`,
        priority: 'P0',
        type: '数据缺口',
        object: `${date} 批次`,
        evidence: `有价率 ${pct(view.current.valid_rate)}；有效 ${view.current.valid_count} / 唯一键 ${view.current.total_keys}；低于 90% 阈值`,
        default_status: '待核验',
        target: { type: 'quality', date },
        action_hint: '打开数据体检',
        brand: null,
        model_id: null
      });
    }

    index.dates
      .filter((item) => item >= startDate && item <= date)
      .forEach((batchDate) => {
        const quality = index.qualityByDate.get(batchDate);
        if (!quality || quality.quality_status === 'complete') return;
        addTask({
          key: `${date}|${windowDays}|${condition}|${scope}|批次覆盖|${batchDate}`,
          dedupe_key: `batch|${batchDate}`,
          priority: quality.quality_status === 'partial' ? 'P1' : 'P2',
          type: '批次覆盖',
          object: `${batchDate} 批次`,
          evidence: `覆盖 ${pct(quality.coverage, 1)}；状态 ${QUALITY_META[quality.quality_status]?.label || quality.quality_status}；缺失 SKU 不参与涨跌`,
          default_status: '待核验',
          target: { type: 'quality', date: batchDate },
          action_hint: '查看覆盖时间线',
          brand: null,
          model_id: null
        });
      });

    view.conditionSpread.same_price_models.slice(0, 6).forEach((item) => {
      addTask({
        key: `${date}|${windowDays}|${condition}|${scope}|成色映射|${item.model_id}|${item.memory_id}`,
        dedupe_key: `mapping|${item.model_id}|${item.memory_id}`,
        priority: 'P1',
        type: '映射检查',
        object: `${fullModelName(item.brand, item.model_name)} · ${item.memory}`,
        evidence: `窗口内靓机 / 小花 / 大花逐日同价；仅提示复核成色映射与源报价，不当作真实折价`,
        default_status: '待核验',
        target: { type: 'model', modelId: item.model_id, memoryId: item.memory_id, condition: '靓机' },
        action_hint: '查看三档成色',
        brand: item.brand,
        model_id: item.model_id
      });
    });

    if (view.current.zero_or_missing > 0) {
      addTask({
        key: `${date}|${windowDays}|${condition}|${scope}|零价核验|${date}`,
        dedupe_key: `zero|${date}`,
        priority: 'P2',
        type: '数据缺口',
        object: `${date} 零价 / 缺价`,
        evidence: `零价或缺价 ${view.current.zero_or_missing} 条；不计入有效市场价，也不按降价处理`,
        default_status: '待核验',
        target: { type: 'quotes', date },
        action_hint: '查看当日报价单',
        brand: null,
        model_id: null
      });
    }

    if ((view.quality?.missing_memory_count || 0) > 0) {
      addTask({
        key: `${date}|${windowDays}|${condition}|${scope}|字段缺口|${date}`,
        dedupe_key: `memory|${date}`,
        priority: 'P2',
        type: '数据缺口',
        object: `${date} 内存展示名`,
        evidence: `内存展示名缺失 ${view.quality.missing_memory_count} 条；已回退展示为“内存 + memory_id”，未阻断日快照`,
        default_status: '待核验',
        target: { type: 'quality', date },
        action_hint: '打开数据体检',
        brand: null,
        model_id: null
      });
    }

    view.brands
      .filter((brand) => brand.day_status === '有效' && Math.abs(brand.day_median_change) >= 0.03)
      .slice(0, 5)
      .forEach((brand) => {
        addTask({
          key: `${date}|${windowDays}|${condition}|${scope}|品牌异动|${brand.brand}`,
          dedupe_key: `brand|${brand.brand}`,
          priority: 'P2',
          type: '行情跟进',
          object: `${brand.brand} 品牌日变动`,
          evidence: `同 SKU 变动中位 ${signedPct(brand.day_median_change)}；可比 ${brand.day_comparable}；上涨 ${brand.day_up} / 下跌 ${brand.day_down}`,
          default_status: '待观察',
          target: { type: 'brand', brand: brand.brand },
          action_hint: '打开品牌监控',
          brand: brand.brand,
          model_id: null
        });
      });

    const priorityOrder = { P0: 0, P1: 1, P2: 2 };
    tasks.sort((a, b) => {
      if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
        return priorityOrder[a.priority] - priorityOrder[b.priority];
      }
      return a.type.localeCompare(b.type, 'zh-CN');
    });

    return tasks;
  }

  function generateBrief(view) {
    const scopeLabel = view.scope === 'focus' ? '重点观察池' : '全量机型';
    const conditionLabel = view.condition === 'all' ? '全成色' : view.condition;
    const strongest = view.briefContext.strongestBrand;
    const weakest = view.briefContext.weakestBrand;
    const mover = view.briefContext.maxMover;
    const qualityLabel = QUALITY_META[view.current.quality_status]?.label || view.current.quality_status;
    const downRatio = view.current.comparable
      ? view.current.down / view.current.comparable
      : null;
    const lines = [
      `【价脉行情简报】${view.date}｜${scopeLabel}｜${conditionLabel}｜${view.windowDays}D`,
      `数据可用性：批次${qualityLabel}，有价率 ${pct(view.current.valid_rate)}，最新两日匹配率 ${pct(view.current.latest_two_day_match)}。`,
      `市场方向：稳健指数 ${safeNumberText(view.current.robust_index)}（日变化 ${signedPct(view.current.robust_day_change)}，${view.windowDays}日累计 ${signedPct(view.current.robust_cumulative)}）；原始动能指数 ${safeNumberText(view.current.raw_index)}（${view.windowDays}日累计 ${signedPct(view.current.raw_cumulative)}）。`,
      `涨跌广度：上涨 ${view.current.up} / 下跌 ${view.current.down} / 持平 ${view.current.flat}，下跌面 ${pct(downRatio)}。`,
      `大幅变价：${view.current.large_count} 个（占可比 ${pct(view.current.large_rate)}），已从稳健指数与稳健趋势中统计隔离，原始报价和原始动能指数保留。`,
      strongest && weakest
        ? `品牌强弱：最强 ${strongest.brand}（日变动 ${signedPct(strongest.day_median_change)}，样本 ${strongest.day_comparable}）；最弱 ${weakest.brand}（日变动 ${signedPct(weakest.day_median_change)}，样本 ${weakest.day_comparable}）。`
        : '品牌强弱：当前无可比样本达到 5 条，暂不输出品牌强弱结论。',
      mover
        ? `最大常规异动：${fullModelName(mover.brand, mover.model_name)} · ${mover.memory} · ${mover.condition}，日变化 ${signedPct(mover.day_change)}。`
        : '最大常规异动：当前无可比机型。',
      `数据质量：覆盖不足日已强披露；零价/缺价 ${view.current.zero_or_missing} 条；三档成色同价 ${view.conditionSpread.same_price_models.length} 款，进入映射复核，不当作真实折价。`,
      `动作建议：P0 查看大幅变价与数据可信度；P1 跟进最弱品牌与成色同价；P2 观察承压价格带和批次覆盖。`,
      `口径：平台竞拍参考价，由平台内回收商报价与平台自身销售价综合计算，不引入外部三方价格；非成交价、非结算价，不代表全行业成交价。`
    ];
    return lines.join('\n');
  }

  window.PricePulseEngine = {
    CONDITIONS,
    CONDITION_INDEX,
    QUALITY_META,
    createIndex,
    filterDateMaps,
    computeSeries,
    selectFocusModelIds,
    buildMarketView,
    buildModelDetail,
    generateTasks,
    generateBrief,
    utils: {
      toPrice,
      isPositive,
      median,
      quantile,
      pct,
      signedPct,
      currency,
      signedCurrency,
      escapeHtml,
      fullModelName,
      formatDateTime(value) {
        if (!value) return '—';
        return String(value).replace('T', ' ').slice(0, 16);
      }
    }
  };
})();
