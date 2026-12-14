(function () {
  'use strict';

  const CONDITIONS = ['靓机', '小花', '大花', '外爆', '内爆'];
  const REQUIRED_FIELDS = [
    'business_date',
    'model_id',
    'model_name',
    'brand',
    'memory_id',
    'memory',
    'condition',
    'market_price'
  ];

  const FIELD_LABELS = {
    business_date: '业务日期',
    model_id: '机型 ID',
    model_name: '机型名称',
    brand: '品牌',
    memory_id: '内存 ID',
    memory: '内存展示值',
    condition: '成色',
    market_price: '市场价',
    quote_source: '报价来源'
  };

  const FIELD_ALIASES = {
    business_date: ['business_date', '业务日期', '日期', '报价单日期'],
    model_id: ['model_id', '机型id', '机型ID', '机型 ID'],
    model_name: ['model_name', '机型名称', '机型', '型号'],
    brand: ['brand', '品牌'],
    memory_id: ['memory_id', '内存id', '内存ID', '内存 ID'],
    memory: ['memory', '内存', '内存展示值', '内存展示名'],
    condition: ['condition', '成色', '成色名称'],
    market_price: [
      'market_price',
      '市场价',
      '应用价格(修正)',
      '应用价格（修正）',
      '平台竞拍参考价'
    ],
    quote_source: ['quote_source', '报价来源', '来源']
  };

  function normalizeHeader(value) {
    return String(value ?? '')
      .replace(/^\uFEFF/, '')
      .trim()
      .replace(/\s+/g, '')
      .replaceAll('（', '(')
      .replaceAll('）', ')')
      .toLowerCase();
  }

  const ALIAS_TO_FIELD = new Map();
  Object.entries(FIELD_ALIASES).forEach(([field, aliases]) => {
    aliases.forEach((alias) => ALIAS_TO_FIELD.set(normalizeHeader(alias), field));
  });

  function parseCSV(text) {
    const source = String(text ?? '').replace(/^\uFEFF/, '');
    const records = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let index = 0; index < source.length; index += 1) {
      const char = source[index];
      const next = source[index + 1];
      if (inQuotes) {
        if (char === '"' && next === '"') {
          cell += '"';
          index += 1;
        } else if (char === '"') {
          inQuotes = false;
        } else {
          cell += char;
        }
        continue;
      }

      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        row.push(cell);
        cell = '';
      } else if (char === '\n') {
        row.push(cell);
        records.push(row);
        row = [];
        cell = '';
      } else if (char !== '\r') {
        cell += char;
      }
    }

    if (cell.length || row.length) {
      row.push(cell);
      records.push(row);
    }

    const nonEmpty = records.filter((record) => record.some((item) => String(item).trim() !== ''));
    if (!nonEmpty.length) {
      return {
        headers: [],
        rows: [],
        columnErrors: ['文件为空，未识别到 CSV 表头。']
      };
    }

    const rawHeaders = nonEmpty[0].map((item) => String(item).trim());
    const mappedHeaders = rawHeaders.map((header) => ALIAS_TO_FIELD.get(normalizeHeader(header)) || null);
    const columnErrors = [];
    const seenFields = new Set();
    const duplicateFields = new Set();

    mappedHeaders.forEach((field) => {
      if (!field) return;
      if (seenFields.has(field)) duplicateFields.add(field);
      seenFields.add(field);
    });

    duplicateFields.forEach((field) => {
      columnErrors.push(`表头存在重复列：${FIELD_LABELS[field] || field}`);
    });

    REQUIRED_FIELDS.forEach((field) => {
      if (!seenFields.has(field)) {
        columnErrors.push(`缺少必备列：${FIELD_LABELS[field]}（${field}）`);
      }
    });

    const rows = nonEmpty.slice(1).map((record, rowIndex) => {
      const mapped = { _rowNumber: rowIndex + 2 };
      mappedHeaders.forEach((field, columnIndex) => {
        if (!field) return;
        mapped[field] = String(record[columnIndex] ?? '').trim();
      });
      return mapped;
    });

    return {
      headers: rawHeaders,
      mappedHeaders,
      rows,
      columnErrors
    };
  }

  function isValidDateString(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parts = value.split('-').map(Number);
    const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return date.getUTCFullYear() === parts[0] &&
      date.getUTCMonth() === parts[1] - 1 &&
      date.getUTCDate() === parts[2];
  }

  function previousDateString(dateString) {
    const parts = dateString.split('-').map(Number);
    const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 1));
    return date.toISOString().slice(0, 10);
  }

  function normalizePrice(rawValue) {
    if (rawValue === null || rawValue === undefined || String(rawValue).trim() === '') {
      return { value: null, error: null, isEmpty: true };
    }
    const numeric = Number(String(rawValue).replaceAll(',', '').replace(/^¥/, ''));
    if (!Number.isFinite(numeric)) {
      return { value: null, error: '市场价不是有限数值', isEmpty: false };
    }
    if (numeric < 0) {
      return { value: null, error: '市场价为负数，整批阻断', isEmpty: false };
    }
    return { value: numeric, error: null, isEmpty: false };
  }

  function validateImport(payload, existingIndex) {
    const rows = payload.rows || [];
    const blockingErrors = (payload.columnErrors || []).map((message) => ({
      row: null,
      field: null,
      message
    }));
    const warnings = [];
    const normalized = [];
    const dateSet = new Set();
    const keyPriceMap = new Map();
    const duplicateSamePrice = [];
    const conflicts = [];

    rows.forEach((source) => {
      const rowNumber = source._rowNumber || 0;
      const rowErrors = [];
      const date = String(source.business_date || '').trim();
      const modelId = String(source.model_id || '').trim();
      const modelName = String(source.model_name || '').trim();
      const brand = String(source.brand || '').trim();
      const memoryId = String(source.memory_id || '').trim();
      let memory = String(source.memory || '').trim();
      const condition = String(source.condition || '').trim();
      const quoteSource = String(source.quote_source || '客户基础数据').trim() || '客户基础数据';

      if (!date) rowErrors.push({ field: 'business_date', message: '缺少业务日期' });
      else if (!isValidDateString(date)) rowErrors.push({ field: 'business_date', message: '业务日期需为 YYYY-MM-DD' });
      else dateSet.add(date);

      if (!modelId) rowErrors.push({ field: 'model_id', message: '缺少机型 ID' });
      if (!modelName) rowErrors.push({ field: 'model_name', message: '缺少机型名称' });
      if (!brand) rowErrors.push({ field: 'brand', message: '缺少品牌' });
      if (!memoryId) rowErrors.push({ field: 'memory_id', message: '缺少内存 ID' });
      if (!condition) rowErrors.push({ field: 'condition', message: '缺少成色' });
      else if (!CONDITIONS.includes(condition)) {
        rowErrors.push({
          field: 'condition',
          message: `成色“${condition}”不在固定五类中（${CONDITIONS.join(' / ')}）`
        });
      }

      if (!memory) {
        memory = memoryId ? `内存 ${memoryId}` : '';
        if (memoryId) {
          warnings.push({
            row: rowNumber,
            field: 'memory',
            code: 'missing_memory_label',
            message: `第 ${rowNumber} 行缺少内存展示值，按规则回退为“${memory}”`
          });
        }
      }

      const priceResult = normalizePrice(source.market_price);
      if (priceResult.error) {
        rowErrors.push({ field: 'market_price', message: priceResult.error });
      } else if (priceResult.isEmpty) {
        warnings.push({
          row: rowNumber,
          field: 'market_price',
          message: `第 ${rowNumber} 行市场价为空，保留为缺价记录，不补 0、不按降价处理`
        });
      } else if (priceResult.value === 0) {
        warnings.push({
          row: rowNumber,
          field: 'market_price',
          message: `第 ${rowNumber} 行市场价为 0，标记为零价/未报`
        });
      }

      if (rowErrors.length) {
        rowErrors.forEach((error) => {
          blockingErrors.push({ row: rowNumber, ...error });
        });
        return;
      }

      const uniqueKey = `${date}|${modelId}|${memoryId}|${condition}`;
      const previous = keyPriceMap.get(uniqueKey);
      const priceCanonical = priceResult.value === null ? 'NULL' : String(priceResult.value);

      if (previous) {
        if (previous.priceCanonical !== priceCanonical) {
          conflicts.push({
            key: uniqueKey,
            business_date: date,
            model_id: modelId,
            memory_id: memoryId,
            condition,
            prices: [previous.price, priceResult.value],
            rows: [previous.row, rowNumber]
          });
        } else {
          duplicateSamePrice.push({ key: uniqueKey, rows: [previous.row, rowNumber], price: priceResult.value });
        }
        return;
      }

      const normalizedRow = {
        business_date: date,
        model_id: modelId,
        model_name: modelName,
        brand,
        memory_id: memoryId,
        memory,
        condition,
        market_price: priceResult.value,
        quote_source: quoteSource,
        _rowNumber: rowNumber
      };
      keyPriceMap.set(uniqueKey, {
        price: priceResult.value,
        priceCanonical,
        row: rowNumber,
        normalizedRow
      });
      normalized.push(normalizedRow);
    });

    if (dateSet.size > 1) {
      blockingErrors.push({
        row: null,
        field: 'business_date',
        message: `一次仅允许导入一个业务日期，当前包含 ${Array.from(dateSet).sort().join('、')}；请按日拆分批次`
      });
    }

    conflicts.forEach((conflict) => {
      blockingErrors.push({
        row: conflict.rows[1],
        field: null,
        message: `唯一键冲突：${conflict.key} 出现多个价格（第 ${conflict.rows.join('、')} 行）`
      });
    });

    const businessDate = dateSet.size === 1 ? Array.from(dateSet)[0] : null;
    const uniqueKeys = normalized.length;
    const validRows = normalized.filter((row) => row.market_price !== null && row.market_price > 0);
    const zeroCount = normalized.filter((row) => row.market_price === 0).length;
    const missingPriceCount = normalized.filter((row) => row.market_price === null).length;
    const missingMemoryCount = normalized.filter((row) => /^内存\s/.test(row.memory)).length;
    const largeMoves = [];

    if (businessDate && existingIndex) {
      const previousDate = previousDateString(businessDate);
      const previousMap = existingIndex.byDate.get(previousDate);
      if (previousMap) {
        normalized.forEach((row) => {
          if (row.market_price === null || row.market_price <= 0) return;
          const previous = previousMap.get(`${row.model_id}|${row.memory_id}|${row.condition}`);
          if (!previous || previous.market_price === null || previous.market_price <= 0) return;
          const change = row.market_price / previous.market_price - 1;
          if (Math.abs(change) > 0.3) {
            largeMoves.push({
              row: row._rowNumber,
              model_id: row.model_id,
              model_name: row.model_name,
              memory_id: row.memory_id,
              condition: row.condition,
              current: row.market_price,
              previous: previous.market_price,
              change
            });
          }
        });
      }
    }

    largeMoves.forEach((item) => {
      warnings.push({
        row: item.row,
        field: 'market_price',
        code: 'large_move',
        message: `第 ${item.row} 行 ${item.model_name} ${item.memory_id} ${item.condition} 相对上一日变化 ${(item.change * 100).toFixed(2)}%，将保留原始报价并从稳健聚合统计隔离`
      });
    });

    const baseline = Math.max(1, existingIndex?.baseline || 0, uniqueKeys);
    const coverage = uniqueKeys ? Math.min(1, uniqueKeys / baseline) : 0;
    const invalid = blockingErrors.length > 0;
    let qualityStatus = 'invalid';
    if (!invalid) {
      if (coverage < 0.75) qualityStatus = 'partial';
      else if (coverage < 0.9) qualityStatus = 'warning';
      else qualityStatus = 'complete';
    }

    const batchStem = businessDate ? businessDate.replaceAll('-', '') : 'UNKNOWN';
    const existingBatch = businessDate && existingIndex?.qualityByDate.get(businessDate);
    const batchId = `B-${batchStem}-${existingBatch ? '02' : '01'}`;
    const dataVersion = `PP-IMPORT-${batchStem}-${existingBatch ? '02' : '01'}`;
    const publishRows = normalized.map((row) => ({
      business_date: row.business_date,
      model_id: row.model_id,
      model_name: row.model_name,
      brand: row.brand,
      memory_id: row.memory_id,
      memory: row.memory,
      condition: row.condition,
      market_price: row.market_price,
      quote_source: row.quote_source,
      batch_id: batchId,
      data_version: dataVersion
    }));

    return {
      business_date: businessDate,
      batch_id: batchId,
      data_version: dataVersion,
      replaces_existing: Boolean(existingBatch),
      total_input_rows: rows.length,
      unique_keys: uniqueKeys,
      valid_count: validRows.length,
      zero_count: zeroCount,
      missing_price_count: missingPriceCount,
      missing_memory_count: missingMemoryCount,
      duplicate_same_price_count: duplicateSamePrice.length,
      duplicate_same_price: duplicateSamePrice,
      conflicts,
      blocking_errors: blockingErrors,
      warnings,
      large_moves: largeMoves,
      coverage,
      quality_status: qualityStatus,
      can_publish: !invalid && uniqueKeys > 0,
      publish_rows: publishRows,
      preview_rows: normalized.slice(0, 100)
    };
  }

  window.PricePulseImport = {
    REQUIRED_FIELDS,
    FIELD_LABELS,
    parseCSV,
    validateImport
  };
})();
