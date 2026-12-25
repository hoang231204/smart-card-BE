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

const router = Router();
router.use(authenticateJWT);

// Product categories (parent-child)
router.get('/product-categories', handleListProductCategories);
router.post('/product-categories', handleCreateProductCategory);
router.put('/product-categories/:id', handleUpdateProductCategory);
router.delete('/product-categories/:id', handleDeleteProductCategory);

// Products
router.get('/products', handleListProducts);
router.post('/products', handleCreateProduct);
router.put('/products/:id', handleUpdateProduct);
router.delete('/products/:id', handleDeleteProduct);

export default router;
