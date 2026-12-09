import assert from 'node:assert/strict';
import test from 'node:test';
import { Model, ModelStatic, Op } from 'sequelize';
import {
  getDataInPageAndFields,
  getFields,
  getPage,
  getPayload,
  parseSortOrder,
} from '../src/api/v1/utils/queryPagination';

interface MockRow {
  id: number;
  orderCode: string;
  status: string;
  totalAmount: number;
  createdAt: string;
  toJSON(): Record<string, unknown>;
}

function makeMockRows(count: number): MockRow[] {
  return Array.from({ length: count }, (_, idx) => {
    const id = idx + 1;
    const row = {
      id,
      orderCode: `ORD-${String(id).padStart(4, '0')}`,
      status: id % 2 === 0 ? 'PAID' : 'PENDING',
      totalAmount: id * 10000,
      createdAt: `2026-12-${String((id % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
    };
    return {
      ...row,
      toJSON: () => ({ ...row }),
    };
  });
}

function createMockModel(rows: MockRow[]) {
  let lastCountOptions: Record<string, unknown> | undefined;
  let lastFindAllOptions: Record<string, unknown> | undefined;

  const mockModel = {
    async count(options?: Record<string, unknown>) {
      lastCountOptions = options;
      return rows.length;
    },
    async findAll(options?: Record<string, unknown>) {
      lastFindAllOptions = options;
      const offset = Number(options?.offset ?? 0);
      const limit = Number(options?.limit ?? rows.length);

      let result = [...rows];
      const order = options?.order as [string, 'ASC' | 'DESC'][] | undefined;
      if (Array.isArray(order) && order.length > 0) {
        result.sort((a, b) => {
          for (const [field, dir] of order) {
            const av = (a as unknown as Record<string, unknown>)[field];
            const bv = (b as unknown as Record<string, unknown>)[field];
            if (av === bv) continue;
            const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
            return dir === 'DESC' ? -cmp : cmp;
          }
          return 0;
        });
      }

      return result.slice(offset, offset + limit);
    },
  } as unknown as ModelStatic<Model>;

  return {
    mockModel,
    getLastCountOptions: () => lastCountOptions,
    getLastFindAllOptions: () => lastFindAllOptions,
  };
}

test('getPage: default per_page=25 and page=1, handles non-integer inputs', () => {
  const items = Array.from({ length: 60 }, (_, i) => i + 1);
  const res = getPage(items, 'invalid', 'abc');

  assert.equal(res.per_page, 25);
  assert.equal(res.current_page, 1);
  assert.equal(res.last_page, 3);
  assert.equal(res.total, 60);
  assert.equal(res.from, 1);
  assert.equal(res.to, 25);
  assert.equal(res.items.length, 25);
});

test('getPage: per_page <= 0 returns all items and page > last_page clamps to last_page', () => {
  const items = Array.from({ length: 12 }, (_, i) => i + 1);

  const allRes = getPage(items, 0, 1);
  assert.equal(allRes.per_page, 12);
  assert.equal(allRes.items.length, 12);
  assert.equal(allRes.last_page, 1);

  const clampedRes = getPage(items, 5, 99);
  assert.equal(clampedRes.current_page, 3);
  assert.equal(clampedRes.last_page, 3);
  assert.equal(clampedRes.from, 11);
  assert.equal(clampedRes.to, 12);
  assert.deepEqual(clampedRes.items, [11, 12]);
});

test('getPayload: maps queryArgs, casts bool/int/float, and parses filtered param safely', () => {
  const query = {
    status: 'PAID',
    isActive: 'true',
    staffId: '42',
    rate: '1.5',
    filtered: 'orderCode|ORD-00,unauthorizedField|hack',
  };
  const schema = {
    status: 'status',
    isActive: 'is_active',
    staffId: 'staff_id',
    rate: 'rate',
    orderCode: 'order_code',
  };

  const payload = getPayload(query, schema, {
    boolArgs: ['isActive'],
    intArgs: ['staffId'],
    floatArgs: ['rate'],
  }) as Record<string, unknown>;

  assert.equal(payload.status, 'PAID');
  assert.equal(payload.is_active, true);
  assert.equal(payload.staff_id, 42);
  assert.equal(payload.rate, 1.5);
  assert.deepEqual(payload.order_code, { [Op.like]: '%ORD-00%' });
  assert.equal('unauthorizedField' in payload, false);
});

test('parseSortOrder: supports JSON array, comma-separated string, and extraSort priority', () => {
  const jsonOrder = parseSortOrder('["-createdAt","id"]', ['status']);
  assert.deepEqual(jsonOrder, [
    ['status', 'ASC'],
    ['createdAt', 'DESC'],
    ['id', 'ASC'],
  ]);

  const csvOrder = parseSortOrder('-totalAmount,id');
  assert.deepEqual(csvOrder, [
    ['totalAmount', 'DESC'],
    ['id', 'ASC'],
  ]);
});

test('getFields: serializes items via toDictFunc or toJSON and filters selected fields', () => {
  const rows = makeMockRows(2);
  const picked = getFields(rows, ['id', 'orderCode']);
  assert.deepEqual(picked, [
    { id: 1, orderCode: 'ORD-0001' },
    { id: 2, orderCode: 'ORD-0002' },
  ]);

  const custom = getFields(rows, 'id,customLabel', (r) => ({
    id: r.id,
    customLabel: `Code:${r.orderCode}`,
    hidden: true,
  }));
  assert.deepEqual(custom, [
    { id: 1, customLabel: 'Code:ORD-0001' },
    { id: 2, customLabel: 'Code:ORD-0002' },
  ]);
});

test('getDataInPageAndFields: default page (page=1, per_page=25) with modelName key', async () => {
  const rows = makeMockRows(120);
  const { mockModel } = createMockModel(rows);

  const res = await getDataInPageAndFields({
    model: mockModel,
    modelName: 'orders',
    requestQuery: {},
  });

  assert.equal(res.total, 120);
  assert.equal(res.from, 1);
  assert.equal(res.to, 25);
  assert.equal(res.per_page, 25);
  assert.equal(res.current_page, 1);
  assert.equal(res.last_page, 5);
  assert.equal((res.orders as unknown[]).length, 25);
  assert.deepEqual(res.data, []);
});

test('getDataInPageAndFields: custom page/per_page, sort, fields, and data_field=true override', async () => {
  const rows = makeMockRows(30);
  const { mockModel, getLastFindAllOptions } = createMockModel(rows);

  const res = await getDataInPageAndFields({
    model: mockModel,
    modelName: 'orders',
    requestQuery: {
      page: '2',
      per_page: '10',
      sort: '["-id"]',
      fields: ['id', 'orderCode'],
      data_field: 'true',
    },
  });

  assert.equal(res.total, 30);
  assert.equal(res.from, 11);
  assert.equal(res.to, 20);
  assert.equal(res.per_page, 10);
  assert.equal(res.current_page, 2);
  assert.equal(res.last_page, 3);
  assert.deepEqual(res.orders, []);
  assert.equal(res.data.length, 10);
  assert.deepEqual(res.data[0], { id: 20, orderCode: 'ORD-0020' });
  assert.deepEqual(getLastFindAllOptions()?.order, [['id', 'DESC']]);
});

test('getDataInPageAndFields: page > last_page clamps to last_page', async () => {
  const rows = makeMockRows(12);
  const { mockModel } = createMockModel(rows);

  const res = await getDataInPageAndFields({
    model: mockModel,
    modelName: 'orders',
    requestQuery: { page: '50', per_page: '5' },
  });

  assert.equal(res.current_page, 3);
  assert.equal(res.last_page, 3);
  assert.equal(res.from, 11);
  assert.equal(res.to, 12);
  assert.equal((res.orders as unknown[]).length, 2);
});

test('getDataInPageAndFields: total == 0 returns from=0, to=0, last_page=1, empty arrays', async () => {
  const { mockModel } = createMockModel([]);

  const res = await getDataInPageAndFields({
    model: mockModel,
    modelName: 'orders',
    requestQuery: { page: '3', per_page: '10' },
  });

  assert.deepEqual(res, {
    orders: [],
    data: [],
    total: 0,
    from: 0,
    to: 0,
    per_page: 10,
    current_page: 1,
    last_page: 1,
  });
});
