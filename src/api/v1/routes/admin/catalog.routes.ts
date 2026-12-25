import { Router } from 'express';
import {
  handleCreateProduct,
  handleCreateProductCategory,
  handleDeleteProduct,
  handleDeleteProductCategory,
  handleListProductCategories,
  handleListProducts,
  handleUpdateProduct,
  handleUpdateProductCategory,
} from '../../controllers/admin/catalog.controller';
import { authenticateJWT } from '../../middlewares/admin/auth.middleware';
import {
  requireAnyPermission,
  requirePermission,
} from '../../middlewares/admin/requirePermission.middleware';

const router = Router();
router.use(authenticateJWT);

// Product categories (parent-child)
router.get(
  '/product-categories',
  requireAnyPermission('product_category_view', 'product_view', 'order_view', 'order_create'),
  handleListProductCategories
);
router.post(
  '/product-categories',
  requirePermission('product_category_create'),
  handleCreateProductCategory
);
router.put(
  '/product-categories/:id',
  requirePermission('product_category_edit'),
  handleUpdateProductCategory
);
router.delete(
  '/product-categories/:id',
  requirePermission('product_category_delete'),
  handleDeleteProductCategory
);

// Products
router.get(
  '/products',
  requireAnyPermission('product_view', 'order_view', 'order_create'),
  handleListProducts
);
router.post('/products', requirePermission('product_create'), handleCreateProduct);
router.put('/products/:id', requirePermission('product_edit'), handleUpdateProduct);
router.delete('/products/:id', requirePermission('product_delete'), handleDeleteProduct);

export default router;
