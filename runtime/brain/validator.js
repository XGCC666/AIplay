'use strict';

function typeMatches(value, expected) {
  if (Array.isArray(expected)) return expected.some((t) => typeMatches(value, t));
  switch (expected) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    case 'array':
      return Array.isArray(value);
    case 'object':
      return value !== null && typeof value === 'object' && !Array.isArray(value);
    default:
      return true;
  }
}

function stableKey(val) {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return '[' + val.map(stableKey).join(',') + ']';
  const keys = Object.keys(val).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableKey(val[k])).join(',') + '}';
}

function validateNode(value, schema, path, errors) {
  if (!schema || typeof schema !== 'object') return;

  if (schema.type && !typeMatches(value, schema.type)) {
    errors.push(`${path}: 期望类型 ${JSON.stringify(schema.type)}，实际为 ${value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value}`);
    return;
  }

  if (Array.isArray(schema.enum)) {
    const matched = schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value));
    if (!matched) {
      errors.push(`${path}: 值 ${JSON.stringify(value)} 不在允许枚举 ${JSON.stringify(schema.enum)} 中`);
    }
  }

  if (Object.prototype.hasOwnProperty.call(schema, 'const')) {
    if (JSON.stringify(value) !== JSON.stringify(schema.const)) {
      errors.push(`${path}: 值必须等于 ${JSON.stringify(schema.const)}`);
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errors.push(`${path}: ${value} 小于最小值 ${schema.minimum}`);
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errors.push(`${path}: ${value} 大于最大值 ${schema.maximum}`);
    }
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
      errors.push(`${path}: ${value} 必须大于 ${schema.exclusiveMinimum}`);
    }
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
      errors.push(`${path}: ${value} 必须小于 ${schema.exclusiveMaximum}`);
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push(`${path}: 字符串长度不足 ${schema.minLength}`);
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      errors.push(`${path}: 字符串长度超过 ${schema.maxLength}`);
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          errors.push(`${path}: 不匹配正则 ${schema.pattern}`);
        }
      } catch (err) {
        errors.push(`${path}: 动作 Schema 正则无效 (${err.message})`);
      }
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push(`${path}: 数组元素数不足 ${schema.minItems}`);
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errors.push(`${path}: 数组元素数超过 ${schema.maxItems}`);
    }
    if (schema.uniqueItems === true) {
      const seen = new Set();
      for (let idx = 0; idx < value.length; idx++) {
        const key = stableKey(value[idx]);
        if (seen.has(key)) {
          errors.push(`${path}[${idx}]: 数组元素不可重复`);
          break;
        }
        seen.add(key);
      }
    }
    if (schema.items && typeof schema.items === 'object') {
      value.forEach((item, idx) => validateNode(item, schema.items, `${path}[${idx}]`, errors));
    }
  }

  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const props = schema.properties || {};
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, key) || value[key] === undefined) {
          errors.push(`${path}.${key}: 缺少必填字段`);
        }
      }
    }
    for (const [key, val] of Object.entries(value)) {
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        validateNode(val, props[key], `${path}.${key}`, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}.${key}: 不允许未声明的额外字段`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateNode(val, schema.additionalProperties, `${path}.${key}`, errors);
      }
    }
  }
}

/**
 * 校验动作名是否存在于允许动作集合，且参数满足其 JSON Schema。
 */
function validateActionData(actionDef, rawData) {
  if (!actionDef || typeof actionDef !== 'object') {
    return { valid: false, errors: ['目标动作未注册或不在当前允许列表中'] };
  }
  const schema = actionDef.schema;
  if (!schema || Object.keys(schema).length === 0) {
    if (rawData === undefined || rawData === null || rawData === '') {
      return { valid: true, errors: [], normalizedData: undefined };
    }
    let parsedEmpty = rawData;
    if (typeof rawData === 'string') {
      try {
        parsedEmpty = JSON.parse(rawData);
      } catch {
        return { valid: false, errors: ['该动作不接受额外参数'] };
      }
    }
    if (parsedEmpty === null || parsedEmpty === undefined) {
      return { valid: true, errors: [], normalizedData: undefined };
    }
    if (typeof parsedEmpty === 'object' && !Array.isArray(parsedEmpty) && Object.keys(parsedEmpty).length === 0) {
      return { valid: true, errors: [], normalizedData: undefined };
    }
    return { valid: false, errors: ['该动作无参数结构，不允许传入额外参数'] };
  }

  let parsed = rawData;
  if (typeof rawData === 'string') {
    try {
      parsed = JSON.parse(rawData);
    } catch (err) {
      return { valid: false, errors: [`参数不是合法 JSON 字符串: ${err.message}`] };
    }
  }

  if (parsed === undefined) {
    const needsValue =
      schema.type !== 'null' &&
      !(Array.isArray(schema.type) && schema.type.includes('null'));
    if (needsValue) {
      return { valid: false, errors: ['该动作需要参数对象，但未提供 data'] };
    }
  }

  const errors = [];
  validateNode(parsed, schema, 'data', errors);
  return {
    valid: errors.length === 0,
    errors,
    normalizedData: parsed,
  };
}

module.exports = { validateActionData };
