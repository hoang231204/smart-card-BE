import { FindAndCountOptions, Includeable, Model, ModelStatic, Op, WhereOptions } from 'sequelize';

export type QueryParams = Record<string, unknown>;

export interface PageResult<T> {
  items: T[];
  total: number;
  from: number;
  to: number;
  per_page: number;
  current_page: number;
  last_page: number;
}

export interface PayloadOptions {
  boolArgs?: string[];
  intArgs?: string[];
  floatArgs?: string[];
}

export interface PaginatedResponse<T = Record<string, unknown>> {
  [modelName: string]: unknown;
  data: T[];
  total: number;
  from: number;
  to: number;
  per_page: number;
  current_page: number;
  last_page: number;
}

export interface GetDataInPageAndFieldsOptions<M extends Model> {
  model: ModelStatic<M>;
  modelName: string;
  payload?: WhereOptions;
  requestQuery?: QueryParams;
  dataField?: boolean;
  toDictFunc?: (obj: M) => Record<string, unknown>;
  getall?: boolean;
  distinct?: boolean;
  include?: Includeable | Includeable[];
  additionFilter?: WhereOptions;
  extraSort?: string[];
  allowedSortFields?: string[];
}

function parseStrictInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return null;
}

function getSingleQueryValue(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const first = value[0];
    return first !== undefined && first !== null ? String(first) : undefined;
  }
  if (value === undefined || value === null) {
    return undefined;
  }
  return String(value);
}

function parseQueryBoolean(value: unknown): boolean | undefined {
  const raw = getSingleQueryValue(value)?.trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return undefined;
}

/**
 * 1. Paginates an in-memory array following the exact pagination rules:
 * - Default per_page = 25, page_num = 1 when omitted or non-integer.
 * - If per_page <= 0, returns all items (per_page = max(data.length, 1)).
 * - If page_num is non-integer or < 1 -> page 1; if > last_page -> last_page.
 */
export function getPage<T>(
  data: T[],
  perPage: unknown = 25,
  pageNum: unknown = 1
): PageResult<T> {
  const total = data.length;
  const parsedPerPage = parseStrictInt(perPage);
  const rawPerPage = parsedPerPage === null ? 25 : parsedPerPage;
  const effectivePerPage = rawPerPage <= 0 ? Math.max(total, 1) : rawPerPage;

  const lastPage = total > 0 ? Math.max(1, Math.floor((total - 1) / effectivePerPage) + 1) : 1;
  const parsedPage = parseStrictInt(pageNum);
  let currentPage = parsedPage === null || parsedPage < 1 ? 1 : parsedPage;
  if (currentPage > lastPage) {
    currentPage = lastPage;
  }

  const startIndex = (currentPage - 1) * effectivePerPage;
  const items = total === 0 ? [] : data.slice(startIndex, startIndex + effectivePerPage);
  const from = total === 0 ? 0 : startIndex + 1;
  const to = total === 0 ? 0 : Math.min(startIndex + items.length, total);

  return {
    items,
    total,
    from,
    to,
    per_page: effectivePerPage,
    current_page: currentPage,
    last_page: lastPage,
  };
}

/**
 * 2. Builds a Sequelize WhereOptions filter payload from req.query using a schema mapping.
 * - Supports `filtered=field1|value1,field2|value2` -> `{ [mappedField]: { [Op.like]: '%value%' } }`
 *   (only accepts fields whitelisted in `queryArgs`).
 * - Supports automatic type casting via `boolArgs`, `intArgs`, and `floatArgs`.
 */
export function getPayload(
  requestQuery: QueryParams = {},
  queryArgs: Record<string, string> = {},
  options: PayloadOptions = {}
): WhereOptions {
  const { boolArgs = [], intArgs = [], floatArgs = [] } = options;
  const boolSet = new Set(boolArgs);
  const intSet = new Set(intArgs);
  const floatSet = new Set(floatArgs);

  const payload: Record<string, unknown> = {};

  for (const [paramName, mappedField] of Object.entries(queryArgs)) {
    const raw = getSingleQueryValue(requestQuery[paramName]);
    if (raw === undefined || raw === '') {
      continue;
    }

    if (boolSet.has(paramName)) {
      payload[mappedField] = raw.trim().toLowerCase() === 'true';
    } else if (intSet.has(paramName)) {
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isNaN(parsed)) {
        payload[mappedField] = parsed;
      }
    } else if (floatSet.has(paramName)) {
      const parsed = Number.parseFloat(raw);
      if (!Number.isNaN(parsed)) {
        payload[mappedField] = parsed;
      }
    } else {
      payload[mappedField] = raw;
    }
  }

  // Handle `filtered=field1|value1,field2|value2`
  const filteredRaw = getSingleQueryValue(requestQuery.filtered);
  if (filteredRaw && filteredRaw.trim()) {
    const pairs = filteredRaw.split(',');
    for (const pair of pairs) {
      const sepIndex = pair.indexOf('|');
      if (sepIndex <= 0) continue;

      const fieldKey = pair.slice(0, sepIndex).trim();
      const fieldValue = pair.slice(sepIndex + 1).trim();
      const mappedField = queryArgs[fieldKey];
      if (!mappedField || fieldValue === '') continue;

      payload[mappedField] = { [Op.like]: `%${fieldValue}%` };
    }
  }

  return payload as WhereOptions;
}

/**
 * Normalizes `fields` query param (array of strings or comma-separated string).
 */
export function parseFieldsParam(fields?: unknown): string[] {
  if (!fields) return [];
  const rawList = Array.isArray(fields) ? fields : [fields];
  const result: string[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'string') continue;
    for (const part of entry.split(',')) {
      const trimmed = part.trim();
      if (trimmed) result.push(trimmed);
    }
  }
  return Array.from(new Set(result));
}

/**
 * 3. Serializes items in the current page and optionally picks only requested fields.
 * - Priority: `toDictFunc(obj)` -> `obj.toDict()` -> `obj.toJSON()` -> shallow object copy.
 */
export function getFields<T>(
  data: T[],
  fields?: string[] | string,
  toDictFunc?: (obj: T) => Record<string, unknown>
): Record<string, unknown>[] {
  const requestedFields = parseFieldsParam(fields);

  return data.map((item) => {
    let serialized: Record<string, unknown>;
    if (toDictFunc) {
      serialized = toDictFunc(item);
    } else if (
      item &&
      typeof item === 'object' &&
      'toDict' in item &&
      typeof (item as { toDict?: unknown }).toDict === 'function'
    ) {
      serialized = (item as { toDict: () => Record<string, unknown> }).toDict();
    } else if (
      item &&
      typeof item === 'object' &&
      'toJSON' in item &&
      typeof (item as { toJSON?: unknown }).toJSON === 'function'
    ) {
      serialized = (item as { toJSON: () => Record<string, unknown> }).toJSON();
    } else {
      serialized = { ...(item as Record<string, unknown>) };
    }

    if (requestedFields.length === 0) {
      return serialized;
    }

    const picked: Record<string, unknown> = {};
    for (const field of requestedFields) {
      if (Object.prototype.hasOwnProperty.call(serialized, field)) {
        picked[field] = serialized[field];
      }
    }
    return picked;
  });
}

/**
 * Parses `sort` query param supporting both JSON array `["-createdAt","id"]`
 * and comma-separated string `-createdAt,id`, merging `extraSort` first.
 */
export function parseSortOrder(
  sortParam: unknown,
  extraSort?: string[],
  allowedSortFields?: string[]
): [string, 'ASC' | 'DESC'][] {
  const sortTokens: string[] = [];

  if (Array.isArray(extraSort)) {
    for (const token of extraSort) {
      if (typeof token === 'string' && token.trim()) {
        sortTokens.push(token.trim());
      }
    }
  }

  if (sortParam !== undefined && sortParam !== null && sortParam !== '') {
    if (Array.isArray(sortParam)) {
      for (const token of sortParam) {
        if (typeof token === 'string' && token.trim()) {
          sortTokens.push(token.trim());
        }
      }
    } else if (typeof sortParam === 'string') {
      const trimmed = sortParam.trim();
      let parsedFromJson = false;
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            parsedFromJson = true;
            for (const token of parsed) {
              if (typeof token === 'string' && token.trim()) {
                sortTokens.push(token.trim());
              }
            }
          }
        } catch {
          // Fall back to comma-separated parsing
        }
      }
      if (!parsedFromJson) {
        for (const token of trimmed.split(',')) {
          if (token.trim()) {
            sortTokens.push(token.trim());
          }
        }
      }
    }
  }

  const allowedSet = allowedSortFields ? new Set(allowedSortFields) : null;
  const order: [string, 'ASC' | 'DESC'][] = [];
  const seenFields = new Set<string>();

  for (const token of sortTokens) {
    const isDesc = token.startsWith('-');
    const fieldName = isDesc ? token.slice(1).trim() : token.trim();
    if (!fieldName || seenFields.has(fieldName)) continue;
    if (allowedSet && !allowedSet.has(fieldName)) continue;

    seenFields.add(fieldName);
    order.push([fieldName, isDesc ? 'DESC' : 'ASC']);
  }

  return order;
}

/**
 * 4. Full Sequelize list-query helper: filtering, extra Q/WhereOptions, include,
 * sorting, distinct count, pagination, field selection, and standard response shape.
 */
export async function getDataInPageAndFields<M extends Model>(
  options: GetDataInPageAndFieldsOptions<M>
): Promise<PaginatedResponse> {
  const {
    model,
    modelName,
    payload = {},
    requestQuery = {},
    dataField = false,
    toDictFunc,
    getall = false,
    distinct = true,
    include,
    additionFilter,
    extraSort,
    allowedSortFields,
  } = options;

  const whereClauses: WhereOptions[] = [];
  if (payload && Object.keys(payload as Record<string, unknown>).length > 0) {
    whereClauses.push(payload);
  }
  if (additionFilter) {
    whereClauses.push(additionFilter);
  }

  const combinedWhere: WhereOptions | undefined =
    whereClauses.length === 0
      ? undefined
      : whereClauses.length === 1
        ? whereClauses[0]
        : { [Op.and]: whereClauses };

  const order = parseSortOrder(requestQuery.sort, extraSort, allowedSortFields);

  // Count total matching records first to clamp page accurately
  const total = await model.count({
    where: combinedWhere,
    include,
    distinct,
  });

  const parsedPerPage = parseStrictInt(requestQuery.per_page);
  const rawPerPage = parsedPerPage === null ? 25 : parsedPerPage;
  const effectivePerPage =
    getall || rawPerPage <= 0 ? Math.max(total, 1) : rawPerPage;

  const lastPage = total > 0 ? Math.max(1, Math.floor((total - 1) / effectivePerPage) + 1) : 1;

  const parsedPage = parseStrictInt(requestQuery.page);
  let currentPage = parsedPage === null || parsedPage < 1 ? 1 : parsedPage;
  if (currentPage > lastPage) {
    currentPage = lastPage;
  }

  const offset = (currentPage - 1) * effectivePerPage;

  let rows: M[] = [];
  if (total > 0) {
    const findOptions: FindAndCountOptions = {
      where: combinedWhere,
      include,
      order: order.length > 0 ? order : undefined,
      limit: effectivePerPage,
      offset,
    };
    rows = await model.findAll(findOptions);
  }

  const serializedItems = getFields(rows, requestQuery.fields as string[] | string | undefined, toDictFunc);

  const queryDataFieldOverride = parseQueryBoolean(requestQuery.data_field);
  const useDataField = queryDataFieldOverride !== undefined ? queryDataFieldOverride : dataField;

  const from = total === 0 ? 0 : offset + 1;
  const to = total === 0 ? 0 : Math.min(offset + serializedItems.length, total);

  return {
    [modelName]: useDataField ? [] : serializedItems,
    data: useDataField ? serializedItems : [],
    total,
    from,
    to,
    per_page: effectivePerPage,
    current_page: currentPage,
    last_page: lastPage,
  };
}
