import { Request, Response } from 'express';
import { Op } from 'sequelize';
import { AppError } from '../../middlewares/errorHandler';
import { Product, ProductCategory } from '../../models';
import { CatalogStatus } from '../../models/ProductCategory';

function parsePositiveId(raw: string, label: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError(`Invalid ${label}`, 400, 'INVALID_REQUEST');
  }
  return id;
}

// ============================================================
// PRODUCT CATEGORIES (Parent-Child Hierarchy)
// ============================================================

export async function handleListProductCategories(req: Request, res: Response): Promise<void> {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const where: Record<string, unknown> = {};
  if (status === 'ACTIVE' || status === 'INACTIVE') {
    where.status = status;
  }

  const [categories, products] = await Promise.all([
    ProductCategory.findAll({
      where,
      order: [
        ['parentId', 'ASC'],
        ['name', 'ASC'],
      ],
    }),
    Product.findAll({ attributes: ['id', 'categoryId'] }),
  ]);

  const nameById = new Map<number, string>(categories.map((c) => [Number(c.id), c.name]));
  const productCountByCat = new Map<number, number>();
  for (const p of products) {
    const cid = Number(p.categoryId);
    productCountByCat.set(cid, (productCountByCat.get(cid) ?? 0) + 1);
  }

  res.status(200).json({
    success: true,
    data: categories.map((c) => {
      const id = Number(c.id);
      const pid = c.parentId !== null && c.parentId !== undefined ? Number(c.parentId) : null;
      return {
        id,
        name: c.name,
        parentId: pid,
        parentName: pid ? (nameById.get(pid) ?? null) : null,
        status: c.status,
        productCount: productCountByCat.get(id) ?? 0,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      };
    }),
  });
}

export async function handleCreateProductCategory(req: Request, res: Response): Promise<void> {
  const { name, parentId, status } = (req.body ?? {}) as {
    name?: string;
    parentId?: number | string | null;
    status?: CatalogStatus;
  };

  const trimmedName = (name ?? '').trim();
  if (!trimmedName) {
    throw new AppError('Tên danh mục sản phẩm là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  let resolvedParentId: number | null = null;
  if (parentId !== undefined && parentId !== null && String(parentId).trim() !== '') {
    resolvedParentId = parsePositiveId(String(parentId), 'parentId');
    const parent = await ProductCategory.findByPk(resolvedParentId);
    if (!parent) {
      throw new AppError('Danh mục cha không tồn tại.', 404, 'CATEGORY_NOT_FOUND');
    }
  }

  const created = await ProductCategory.create({
    name: trimmedName.slice(0, 150),
    parentId: resolvedParentId,
    status: status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  });

  res.status(201).json({
    success: true,
    data: {
      id: Number(created.id),
      name: created.name,
      parentId: created.parentId !== null ? Number(created.parentId) : null,
      status: created.status,
      createdAt: created.createdAt,
    },
  });
}

export async function handleUpdateProductCategory(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'category id');
  const category = await ProductCategory.findByPk(id);
  if (!category) {
    throw new AppError(`Category not found: ${id}`, 404, 'CATEGORY_NOT_FOUND');
  }

  const { name, parentId, status } = (req.body ?? {}) as {
    name?: string;
    parentId?: number | string | null;
    status?: CatalogStatus;
  };

  const nextName = name !== undefined ? name.trim() : category.name;
  if (!nextName) {
    throw new AppError('Tên danh mục sản phẩm không được để trống.', 400, 'INVALID_REQUEST');
  }

  let nextParentId: number | null =
    category.parentId !== null && category.parentId !== undefined
      ? Number(category.parentId)
      : null;

  if (parentId !== undefined) {
    if (parentId === null || String(parentId).trim() === '') {
      nextParentId = null;
    } else {
      const parsed = parsePositiveId(String(parentId), 'parentId');
      if (parsed === id) {
        throw new AppError('Danh mục không thể chọn chính nó làm danh mục cha.', 400, 'INVALID_PARENT');
      }
      // Prevent cycle (selecting a descendant as parent)
      let cursor: number | null = parsed;
      const visited = new Set<number>([id]);
      while (cursor !== null) {
        if (visited.has(cursor)) {
          throw new AppError('Không thể tạo vòng lặp danh mục cha - con.', 400, 'CATEGORY_CYCLE');
        }
        visited.add(cursor);
        const node: ProductCategory | null = await ProductCategory.findByPk(cursor, {
          attributes: ['id', 'parentId'],
        });
        if (!node) {
          throw new AppError('Danh mục cha không tồn tại.', 404, 'CATEGORY_NOT_FOUND');
        }
        cursor = node.parentId !== null && node.parentId !== undefined ? Number(node.parentId) : null;
      }
      nextParentId = parsed;
    }
  }

  await category.update({
    name: nextName.slice(0, 150),
    parentId: nextParentId,
    ...(status === 'ACTIVE' || status === 'INACTIVE' ? { status } : {}),
  });

  res.status(200).json({
    success: true,
    data: {
      id: Number(category.id),
      name: category.name,
      parentId: category.parentId !== null ? Number(category.parentId) : null,
      status: category.status,
      updatedAt: category.updatedAt,
    },
  });
}

export async function handleDeleteProductCategory(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'category id');
  const category = await ProductCategory.findByPk(id);
  if (!category) {
    throw new AppError(`Category not found: ${id}`, 404, 'CATEGORY_NOT_FOUND');
  }

  const childCount = await ProductCategory.count({ where: { parentId: id } });
  if (childCount > 0) {
    throw new AppError(
      'Không thể xóa danh mục đang có danh mục con. Vui lòng xóa hoặc chuyển danh mục con trước.',
      409,
      'CATEGORY_HAS_CHILDREN'
    );
  }

  const productCount = await Product.count({ where: { categoryId: id } });
  if (productCount > 0) {
    throw new AppError(
      'Không thể xóa danh mục đang có sản phẩm. Vui lòng xóa hoặc chuyển sản phẩm sang danh mục khác trước.',
      409,
      'CATEGORY_HAS_PRODUCTS'
    );
  }

  await category.destroy();
  res.status(200).json({ success: true, data: { deleted: true } });
}

// ============================================================
// PRODUCTS
// ============================================================

const MAX_PRODUCT_IMAGE_CHARS = 2_800_000; // ~2 MB binary

function normalizeProductImageBase64(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    throw new AppError('Hình ảnh sản phẩm không hợp lệ.', 400, 'INVALID_IMAGE');
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_PRODUCT_IMAGE_CHARS) {
    throw new AppError('Hình ảnh sản phẩm quá lớn (tối đa ~2MB).', 400, 'IMAGE_TOO_LARGE');
  }
  return trimmed;
}

export async function handleListProducts(req: Request, res: Response): Promise<void> {
  const where: Record<string, unknown> = {};
  if (req.query.categoryId) {
    where.categoryId = parsePositiveId(String(req.query.categoryId), 'categoryId');
  }
  if (req.query.status === 'ACTIVE' || req.query.status === 'INACTIVE') {
    where.status = req.query.status;
  }
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  if (search) {
    where.name = { [Op.like]: `%${search}%` };
  }

  const [products, categories] = await Promise.all([
    Product.findAll({
      where,
      order: [['createdAt', 'DESC']],
    }),
    ProductCategory.findAll({ attributes: ['id', 'name', 'parentId'] }),
  ]);

  const catMap = new Map<number, { name: string; parentId: number | null }>(
    categories.map((c) => [
      Number(c.id),
      { name: c.name, parentId: c.parentId !== null ? Number(c.parentId) : null },
    ])
  );

  res.status(200).json({
    success: true,
    data: products.map((p) => {
      const cid = Number(p.categoryId);
      const cat = catMap.get(cid);
      const parentName = cat?.parentId ? (catMap.get(cat.parentId)?.name ?? null) : null;
      return {
        id: Number(p.id),
        categoryId: cid,
        categoryName: cat?.name ?? '',
        parentCategoryName: parentName,
        name: p.name,
        price: Number(p.price),
        imageBase64: p.imageBase64 ?? null,
        status: p.status,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      };
    }),
  });
}

export async function handleCreateProduct(req: Request, res: Response): Promise<void> {
  const { categoryId, name, price, imageBase64, status } = (req.body ?? {}) as {
    categoryId?: number | string;
    name?: string;
    price?: number | string;
    imageBase64?: string | null;
    status?: CatalogStatus;
  };

  const parsedCategoryId = parsePositiveId(String(categoryId ?? ''), 'categoryId');
  const category = await ProductCategory.findByPk(parsedCategoryId);
  if (!category) {
    throw new AppError('Danh mục sản phẩm không tồn tại.', 404, 'CATEGORY_NOT_FOUND');
  }

  const trimmedName = (name ?? '').trim();
  if (!trimmedName) {
    throw new AppError('Tên sản phẩm là bắt buộc.', 400, 'INVALID_REQUEST');
  }

  const parsedPrice = Number(price);
  if (!Number.isInteger(parsedPrice) || parsedPrice < 1) {
    throw new AppError('Giá sản phẩm phải là số nguyên dương (VNĐ).', 400, 'INVALID_AMOUNT');
  }

  const normalizedImage = normalizeProductImageBase64(imageBase64);

  const created = await Product.create({
    categoryId: parsedCategoryId,
    name: trimmedName.slice(0, 200),
    price: parsedPrice,
    imageBase64: normalizedImage,
    status: status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  });

  res.status(201).json({
    success: true,
    data: {
      id: Number(created.id),
      categoryId: Number(created.categoryId),
      categoryName: category.name,
      name: created.name,
      price: Number(created.price),
      imageBase64: created.imageBase64 ?? null,
      status: created.status,
      createdAt: created.createdAt,
    },
  });
}

export async function handleUpdateProduct(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'product id');
  const product = await Product.findByPk(id);
  if (!product) {
    throw new AppError(`Product not found: ${id}`, 404, 'PRODUCT_NOT_FOUND');
  }

  const { categoryId, name, price, imageBase64, status } = (req.body ?? {}) as {
    categoryId?: number | string;
    name?: string;
    price?: number | string;
    imageBase64?: string | null;
    status?: CatalogStatus;
  };

  let nextCategoryId = Number(product.categoryId);
  if (categoryId !== undefined) {
    nextCategoryId = parsePositiveId(String(categoryId), 'categoryId');
    const cat = await ProductCategory.findByPk(nextCategoryId);
    if (!cat) {
      throw new AppError('Danh mục sản phẩm không tồn tại.', 404, 'CATEGORY_NOT_FOUND');
    }
  }

  const nextName = name !== undefined ? name.trim() : product.name;
  if (!nextName) {
    throw new AppError('Tên sản phẩm không được để trống.', 400, 'INVALID_REQUEST');
  }

  let nextPrice = Number(product.price);
  if (price !== undefined) {
    nextPrice = Number(price);
    if (!Number.isInteger(nextPrice) || nextPrice < 1) {
      throw new AppError('Giá sản phẩm phải là số nguyên dương (VNĐ).', 400, 'INVALID_AMOUNT');
    }
  }

  const imageUpdate =
    imageBase64 !== undefined ? { imageBase64: normalizeProductImageBase64(imageBase64) } : {};

  await product.update({
    categoryId: nextCategoryId,
    name: nextName.slice(0, 200),
    price: nextPrice,
    ...imageUpdate,
    ...(status === 'ACTIVE' || status === 'INACTIVE' ? { status } : {}),
  });

  res.status(200).json({
    success: true,
    data: {
      id: Number(product.id),
      categoryId: Number(product.categoryId),
      name: product.name,
      price: Number(product.price),
      imageBase64: product.imageBase64 ?? null,
      status: product.status,
      updatedAt: product.updatedAt,
    },
  });
}

export async function handleDeleteProduct(req: Request, res: Response): Promise<void> {
  const id = parsePositiveId(String(req.params.id), 'product id');
  const product = await Product.findByPk(id);
  if (!product) {
    throw new AppError(`Product not found: ${id}`, 404, 'PRODUCT_NOT_FOUND');
  }
  await product.destroy();
  res.status(200).json({ success: true, data: { deleted: true } });
}
