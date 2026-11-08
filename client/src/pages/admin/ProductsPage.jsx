import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import { 
  Package, Plus, Search, Edit2, Trash2, ArrowUpDown, 
  AlertCircle, CheckCircle2 
} from 'lucide-react';

export default function ProductsPage() {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isStockModalOpen, setIsStockModalOpen] = useState(false);

  const [currentProduct, setCurrentProduct] = useState(null);
  const [formData, setFormData] = useState({
    code: '',
    name: '',
    category: '',
    unit: 'قطعة',
    unit_price: '',
    stock_quantity: 0
  });
  const [stockAdjustment, setStockAdjustment] = useState('');
  const [error, setError] = useState('');

  const loadProducts = async () => {
    try {
      const res = await api.getProducts();
      if (res.success) setProducts(res.products);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const handleOpenAdd = () => {
    setFormData({
      code: `PRD-${Math.floor(100 + Math.random() * 900)}`,
      name: '',
      category: '',
      unit: 'قطعة',
      unit_price: '',
      stock_quantity: 0
    });
    setError('');
    setIsAddModalOpen(true);
  };

  const handleOpenEdit = (product) => {
    setCurrentProduct(product);
    setFormData({
      code: product.code,
      name: product.name,
      category: product.category,
      unit: product.unit,
      unit_price: product.unit_price,
      stock_quantity: product.stock_quantity
    });
    setError('');
    setIsEditModalOpen(true);
  };

  const handleOpenStock = (product) => {
    setCurrentProduct(product);
    setStockAdjustment('');
    setError('');
    setIsStockModalOpen(true);
  };

  const handleSubmitAdd = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.addProduct(formData);
      if (res.success) {
        setIsAddModalOpen(false);
        loadProducts();
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubmitEdit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.updateProduct(currentProduct.id, formData);
      if (res.success) {
        setIsEditModalOpen(false);
        loadProducts();
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSubmitStock = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.adjustStock(currentProduct.id, Number(stockAdjustment));
      if (res.success) {
        setIsStockModalOpen(false);
        loadProducts();
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا الصنف من المخزن؟')) return;
    try {
      const res = await api.deleteProduct(id);
      if (res.success) loadProducts();
    } catch (err) {
      alert(err.message);
    }
  };

  const filteredProducts = products.filter(p =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    p.code.toLowerCase().includes(search.toLowerCase()) ||
    (p.category && p.category.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-800">إدارة المخزن والمنتجات</h2>
            <div className="text-xs text-slate-500">
              تسجيل المنتجات وتحديد أسعار البيع الثابتة ومتابعة الرصيد المتاح
            </div>
          </div>
        </div>

        <button
          onClick={handleOpenAdd}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs sm:text-sm shadow-md shadow-blue-500/20 transition-all flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة منتج جديد</span>
        </button>
      </div>

      {/* Search & Stats */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="relative">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المنتج، الكود، أو التصنيف..."
            className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-slate-800"
          />
          <Search className="w-5 h-5 text-slate-400 absolute right-3 top-2.5" />
        </div>
      </div>

      {/* Products Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-600 text-xs">
              <tr>
                <th className="py-3 px-4">كود الصنف</th>
                <th className="py-3 px-4">اسم المنتج</th>
                <th className="py-3 px-4">التصنيف</th>
                <th className="py-3 px-4">الوحدة</th>
                <th className="py-3 px-4">سعر البيع الإلزامي</th>
                <th className="py-3 px-4">رصيد المخزن</th>
                <th className="py-3 px-4 text-center">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-8 text-center text-slate-400 text-sm">
                    لا توجد منتجات مطابقة للبحث.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-3 px-4 font-mono font-medium text-slate-500 text-xs">{p.code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-800">{p.name}</td>
                    <td className="py-3 px-4 text-slate-500 text-xs">{p.category || '-'}</td>
                    <td className="py-3 px-4 text-slate-600 text-xs">{p.unit}</td>
                    <td className="py-3 px-4 font-bold text-emerald-600">
                      {Number(p.unit_price).toFixed(2)} ج.م
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        p.stock_quantity <= 10 
                          ? 'bg-rose-100 text-rose-800' 
                          : p.stock_quantity <= 25 
                          ? 'bg-amber-100 text-amber-800' 
                          : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {p.stock_quantity} {p.unit}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => handleOpenStock(p)}
                          title="تعديل الرصيد"
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer text-xs flex items-center gap-1 font-medium"
                        >
                          <ArrowUpDown className="w-3.5 h-3.5" />
                          <span>رصيد</span>
                        </button>
                        <button
                          onClick={() => handleOpenEdit(p)}
                          title="تعديل الصنف"
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(p.id)}
                          title="حذف الصنف"
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      <Modal
        isOpen={isAddModalOpen || isEditModalOpen}
        onClose={() => { setIsAddModalOpen(false); setIsEditModalOpen(false); }}
        title={isAddModalOpen ? 'إضافة منتج جديد للمخزن' : 'تعديل بيانات المنتج'}
      >
        <form onSubmit={isAddModalOpen ? handleSubmitAdd : handleSubmitEdit} className="space-y-4">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-100 text-rose-700 text-xs rounded-xl">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">كود الصنف (الباركود)</label>
              <input
                type="text"
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                required
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">التصنيف</label>
              <input
                type="text"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                placeholder="مثال: مواد غذائية"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">اسم المنتج كاملاً</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              required
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">وحدة القياس</label>
              <input
                type="text"
                value={formData.unit}
                onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                required
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">سعر البيع (ج.م)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={formData.unit_price}
                onChange={(e) => setFormData({ ...formData, unit_price: e.target.value })}
                required
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">الرصيد المتاح</label>
              <input
                type="number"
                min="0"
                value={formData.stock_quantity}
                onChange={(e) => setFormData({ ...formData, stock_quantity: e.target.value })}
                required
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
              />
            </div>
          </div>

          <div className="pt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => { setIsAddModalOpen(false); setIsEditModalOpen(false); }}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-md cursor-pointer"
            >
              حفظ المنتج
            </button>
          </div>
        </form>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        isOpen={isStockModalOpen}
        onClose={() => setIsStockModalOpen(false)}
        title={`تعديل رصيد: ${currentProduct?.name}`}
      >
        <form onSubmit={handleSubmitStock} className="space-y-4">
          <div className="bg-slate-50 p-3 rounded-xl text-xs text-slate-600">
            الرصيد الحالي بالمخزن: <b className="text-slate-900 text-sm">{currentProduct?.stock_quantity} {currentProduct?.unit}</b>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              الكمية المراد إضافتها أو خصمها (اكتب بالسالب للخصم مثل -5)
            </label>
            <input
              type="number"
              value={stockAdjustment}
              onChange={(e) => setStockAdjustment(e.target.value)}
              placeholder="مثال: +20 أو -5"
              required
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-blue-600"
            />
          </div>

          <div className="pt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsStockModalOpen(false)}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-semibold cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-md cursor-pointer"
            >
              تأكيد التعديل
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
