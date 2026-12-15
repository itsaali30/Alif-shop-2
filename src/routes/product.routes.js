const express = require('express');
const router = express.Router();
const prisma = require('../config/db');

// GET /api/categories
router.get('/categories', async (req, res) => {
  try {
    let categories = [];
    if (prisma && prisma.categories) {
      categories = await prisma.categories.findMany({
        where: { IsActive: true },
        orderBy: { CategoryID: 'asc' }
      });
    }

    if (!categories || categories.length === 0) {
      categories = [
        { CategoryID: 1, CategoryName: 'Dairy, Bread & Eggs', ImageURL: 'https://cdn-icons-png.flaticon.com/512/3050/3050158.png' },
        { CategoryID: 2, CategoryName: 'Snacks & Munchies', ImageURL: 'https://cdn-icons-png.flaticon.com/512/2553/2553691.png' },
        { CategoryID: 3, CategoryName: 'Cold Drinks & Juices', ImageURL: 'https://cdn-icons-png.flaticon.com/512/2405/2405479.png' },
        { CategoryID: 4, CategoryName: 'Fruits & Vegetables', ImageURL: 'https://cdn-icons-png.flaticon.com/512/3194/3194766.png' }
      ];
    }

    res.json({ success: true, categories });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/products
router.get('/products', async (req, res) => {
  try {
    const { categoryId, q } = req.query;
    let products = [];

    if (prisma && prisma.products) {
      const whereClause = { IsActive: true };
      if (categoryId) {
        // Find subcategories under this category
        const subcats = await prisma.subCategories.findMany({
          where: { CategoryID: parseInt(categoryId) },
          select: { SubCategoryID: true }
        });
        const subCatIds = subcats.map(s => s.SubCategoryID);
        if (subCatIds.length > 0) {
          whereClause.SubCategoryID = { in: subCatIds };
        }
      }
      if (q) {
        whereClause.ProductName = { contains: q, mode: 'insensitive' };
      }

      const dbProducts = await prisma.products.findMany({
        where: whereClause,
        orderBy: { ProductID: 'asc' }
      });

      // Fetch variants for each product
      const productIds = dbProducts.map(p => p.ProductID);
      const variants = await prisma.variants.findMany({
        where: { ProductID: { in: productIds } }
      });

      products = dbProducts.map(p => {
        const prodVariants = variants.filter(v => v.ProductID === p.ProductID);
        const defaultVar = prodVariants[0] || {};
        return {
          productId: p.ProductID,
          name: p.ProductName,
          description: p.ProductDescription,
          imageUrl: p.ImageURL || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=300',
          taxRate: p.TaxRate || 0,
          variants: prodVariants.map(v => ({
            variantId: v.VariantID,
            sku: v.SKU,
            unit: v.Unit || 'item',
            weight: v.Weight,
            mrp: parseFloat(v.MRP) || 50,
            salePrice: v.SalePrice || (parseFloat(v.MRP) - 2),
            discountPercent: Math.round(((parseFloat(v.MRP) - v.SalePrice) / parseFloat(v.MRP)) * 100) || 5
          })),
          price: defaultVar.SalePrice || 35,
          mrp: parseFloat(defaultVar.MRP) || 40,
          unit: defaultVar.Unit || 'pack'
        };
      });
    }

    res.json({ success: true, count: products.length, products });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
