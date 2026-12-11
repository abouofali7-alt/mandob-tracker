import React, { useState, useEffect, useMemo } from 'react';
import { 
  ShieldCheck, UserCheck, Users, Plus, Search, Key, Phone, 
  Lock, CheckCircle2, AlertCircle, Trash2, Edit, RefreshCw, 
  Eye, EyeOff, Check, X, Shield, ShoppingCart, RotateCcw, 
  Receipt, ShoppingBag, Boxes, Scale, Building2, MapPin, 
  Package, BarChart2, Radio, Navigation, Truck, FileCheck, 
  ClipboardList, Settings, Sparkles, User, Landmark, Undo2,
  Camera, Fingerprint, Clock, TrendingDown
} from 'lucide-react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import SearchableSelect from '../../components/SearchableSelect';
import { useDebounce } from '../../hooks/useDebounce';
import BiometricEnrollmentSection from '../../components/BiometricEnrollmentSection';
import { formatTime12hAr, isOvernightShift } from '../../utils/shiftTime';
import { useAuth } from '../../context/AuthContext';

// Available System Modules & Permissions
export const SYSTEM_PERMISSIONS = [
  {
    category: '🛒 المبيعات ونقاط البيع',
    items: [
      { id: 'sales', label: 'نقطة البيع (الكاشير المباشر)', icon: ShoppingCart },
      { id: 'returns', label: 'مرتجع المبيعات', icon: RotateCcw },
      { id: 'all-invoices', label: 'سجل الفواتير والحركات', icon: Receipt },
    ]
  },
  {
    category: '📦 المخازن والمشتريات',
    items: [
      { id: 'purchases', label: 'المشتريات وتتبع السيريال', icon: ShoppingBag },
      { id: 'purchase-returns', label: 'مرتجع المشتريات (للمورد)', icon: Undo2 },
      { id: 'side-warehouse', label: 'المخزن الجانبي (الاحتياطي)', icon: Boxes },
      { id: 'inventory-audit', label: 'جرد وتسوية المخازن', icon: Scale },
      { id: 'products', label: 'المنتجات والخدمات والأسعار', icon: Package },
    ]
  },
  {
    category: '💼 الحسابات والشركاء',
    items: [
      { id: 'expenses', label: 'المصروفات وشجرة النفقات', icon: TrendingDown },
      { id: 'employees', label: 'الموظفين والرواتب والعمولات', icon: UserCheck },
      { id: 'partners-accounts', label: 'حسابات المكان والشركاء (المركز المالي)', icon: Landmark },
      { id: 'customers', label: 'العملاء والديون والتحصيل', icon: MapPin },
      { id: 'suppliers', label: 'الموردين والحسابات والمستحقات', icon: Building2 },
      { id: 'reports', label: 'التقارير الشاملة والأرباح', icon: BarChart2 },
      { id: 'settlement', label: 'تسوية وجرد العهدة', icon: FileCheck },
    ]
  },
  {
    category: '🚚 التشغيل وحركة المناديب',
    items: [
      { id: 'work-plan', label: 'خطة العمل وأوامر الشغل', icon: ClipboardList },
      { id: 'active-trips', label: 'الرحلات الجارية وأوامر التشغيل', icon: Navigation },
      { id: 'mapbox-tracking', label: 'تتبع الخريطة المباشر للمناديب', icon: Radio },
      { id: 'dispatch', label: 'تسليم البضاعة والعهدة', icon: Truck },
      { id: 'reps', label: 'قائمة المناديب والفنيين', icon: Users },
    ]
  },
  {
    category: '⚙️ الإدارة والنظام',
    items: [
      { id: 'users', label: 'إدارة الحسابات والصلاحيات', icon: ShieldCheck },
      { id: 'settings', label: 'إعدادات المقر والمتجر والمزامنة', icon: Settings },
    ]
  }
];

// Preset Role Templates
const ROLE_PRESETS = {
  admin: {
    label: 'مدير عام (Admin)',
    job_title: 'المدير العام',
    description: 'كافة صلاحيات النظام والتحكم الكامل',
    permissions: SYSTEM_PERMISSIONS.flatMap(g => g.items.map(it => it.id))
  },
  cashier: {
    label: 'كاشير ومبيعات (Cashier)',
    job_title: 'كاشير مبيعات',
    description: 'نقطة البيع، المرتجعات، وسجل الفواتير، والعملاء',
    permissions: ['sales', 'returns', 'all-invoices', 'customers']
  },
  warehouse: {
    label: 'أمين مخزن (Storekeeper)',
    job_title: 'مسؤول المستودع والمخازن',
    description: 'المشتريات، المخزن الجانبي، الجرد، والمنتجات',
    permissions: ['purchases', 'side-warehouse', 'inventory-audit', 'products']
  },
  accountant: {
    label: 'محاسب مالي (Accountant)',
    job_title: 'محاسب مالي عام',
    description: 'الفواتير، الموردين، العملاء، التقارير المالية، والتسويات',
    permissions: ['all-invoices', 'partners-accounts', 'customers', 'suppliers', 'reports', 'settlement', 'employees']
  },
  supervisor: {
    label: 'مشرف تشغيل ومتابعة (Supervisor)',
    job_title: 'مشرف حركة وتشغيل',
    description: 'خطة العمل، الرحلات الجارية، تسليم العهدة، والتتبع',
    permissions: ['work-plan', 'active-trips', 'mapbox-tracking', 'dispatch', 'settlement', 'reps']
  },
  rep: {
    label: 'مندوب مبيعات / فني (Rep/Tech)',
    job_title: 'مندوب مبيعات وفني صيانة',
    description: 'تطبيق المندوب الميداني لإصدار الفواتير وتسليم الصيانة',
    permissions: []
  },
  custom: {
    label: 'مخصص (Custom)',
    job_title: 'موظف مخصص',
    description: 'تحديد يدوي دقيق لكل شاشة وصلاحية على حدة',
    permissions: []
  }
};

import PasswordResetRequestsPanel from '../../components/PasswordResetRequestsPanel';

export default function UsersPermissionsPage() {
  const { user: currentUser, refreshUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [employees, setEmployees] = useState([]);
  const [departmentsList, setDepartmentsList] = useState([]);

  // Create User Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createUsername, setCreateUsername] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createPhone, setCreatePhone] = useState('');
  const [createJobTitle, setCreateJobTitle] = useState('');
  const [createRole, setCreateRole] = useState('cashier');
  const [createEmployeeId, setCreateEmployeeId] = useState('');
  const [createSalesDeptScope, setCreateSalesDeptScope] = useState('all'); // 'all' | 'specific'
  const [createSalesDepartment, setCreateSalesDepartment] = useState('');
  const [createPermissions, setCreatePermissions] = useState(ROLE_PRESETS.cashier.permissions);
  const [createFacePhoto, setCreateFacePhoto] = useState(null);
  const [createFingerprint, setCreateFingerprint] = useState(null);
  const [createStartTime, setCreateStartTime] = useState('09:00');
  const [createEndTime, setCreateEndTime] = useState('17:00');
  const [createInheritedBio, setCreateInheritedBio] = useState(null);
  const [companyShiftDefaults, setCompanyShiftDefaults] = useState({ start: '09:00', end: '17:00' });
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [createError, setCreateError] = useState('');

  // Edit User Modal
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editSalesDeptScope, setEditSalesDeptScope] = useState('all'); // 'all' | 'specific'
  const [editSalesDepartment, setEditSalesDepartment] = useState('');
  const [editStatus, setEditStatus] = useState('active');
  const [editPassword, setEditPassword] = useState('');
  const [editPermissions, setEditPermissions] = useState([]);
  const [editFacePhoto, setEditFacePhoto] = useState(null);
  const [editFingerprint, setEditFingerprint] = useState(null);
  const [editStartTime, setEditStartTime] = useState('09:00');
  const [editEndTime, setEditEndTime] = useState('17:00');
  const [editInheritedBio, setEditInheritedBio] = useState(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  const loadUsers = async () => {
    try {
      setLoading(true);
      const [res, empRes, catRes, prodRes, shiftRes] = await Promise.all([
        api.getUsers(),
        api.getEmployees().catch(() => ({ success: false, employees: [] })),
        api.getCategories().catch(() => ({ success: false, categories: [] })),
        api.getProducts().catch(() => ({ success: false, products: [] })),
        api.getAttendanceSettings().catch(() => null)
      ]);
      if (shiftRes?.success && shiftRes?.settings) {
        setCompanyShiftDefaults({
          start: shiftRes.settings.work_start_time || '09:00',
          end: shiftRes.settings.work_end_time || '17:00'
        });
      }
      if (res.success) {
        setUsers(res.users || []);
      }
      if (empRes?.success) {
        setEmployees(empRes.employees || []);
      }
      const depts = new Set();
      if (catRes?.categories) {
        catRes.categories.forEach(c => {
          if (c.name) depts.add(c.name.trim());
        });
      }
      if (prodRes?.products) {
        prodRes.products.forEach(p => {
          if (p.department) depts.add(p.department.trim());
          if (p.category) depts.add(p.category.trim());
          if (p.subcategory) depts.add(p.subcategory.trim());
        });
      }
      setDepartmentsList(Array.from(depts).filter(Boolean));
    } catch (err) {
      console.error('Error loading users:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  // Filtered Users
  const filteredUsers = useMemo(() => {
    return users.filter(u => {
      const q = (debouncedSearch || '').trim().toLowerCase();
      const matchSearch = !q || 
        u.name?.toLowerCase().includes(q) ||
        u.username?.toLowerCase().includes(q) ||
        u.phone?.includes(q) ||
        u.job_title?.toLowerCase().includes(q);
      
      const matchRole = roleFilter === 'all' || u.role === roleFilter;
      const matchStatus = statusFilter === 'all' || u.status === statusFilter;

      return matchSearch && matchRole && matchStatus;
    });
  }, [users, debouncedSearch, roleFilter, statusFilter]);

  // Handle Preset Select in Create Modal
  const handleSelectCreatePreset = (presetKey) => {
    setCreateRole(presetKey);
    const preset = ROLE_PRESETS[presetKey];
    if (preset) {
      if (!createJobTitle.trim()) {
        setCreateJobTitle(preset.job_title);
      }
      if (presetKey !== 'custom') {
        setCreatePermissions(preset.permissions || []);
      }
    }
  };

  const toggleCreatePermission = (permId) => {
    setCreatePermissions(prev => {
      if (prev.includes(permId)) {
        return prev.filter(p => p !== permId);
      } else {
        return [...prev, permId];
      }
    });
  };

  const handleOpenCreate = () => {
    setCreateName('');
    setCreateUsername('');
    setCreatePassword('');
    setCreatePhone('');
    setCreateJobTitle(ROLE_PRESETS.cashier.job_title);
    setCreateRole('cashier');
    setCreatePermissions(ROLE_PRESETS.cashier.permissions);
    setCreateEmployeeId('');
    setCreateSalesDeptScope('all');
    setCreateSalesDepartment('');
    setCreateFacePhoto(null);
    setCreateFingerprint(null);
    setCreateStartTime(companyShiftDefaults.start || '09:00');
    setCreateEndTime(companyShiftDefaults.end || '17:00');
    setCreateInheritedBio(null);
    setCreateError('');
    setIsCreateOpen(true);
  };

  const handleCreateEmployeeChange = (empId) => {
    setCreateEmployeeId(empId);
    if (!empId) {
      setCreateInheritedBio(null);
      return;
    }
    const emp = employees.find(e => String(e.id) === String(empId));
    const userWithBio = users.find(u => String(u.employee_id) === String(empId) && (u.face_photo || u.fingerprint_credential));
    const face = emp?.existing_face_photo || userWithBio?.face_photo || null;
    const fp = emp?.existing_fingerprint_credential || userWithBio?.fingerprint_credential || null;
    
    if (face || fp) {
      if (face) setCreateFacePhoto(face);
      if (fp) setCreateFingerprint(fp);
      setCreateInheritedBio({
        face: !!face,
        fingerprint: !!fp,
        empName: emp?.name || 'الموظف'
      });
    } else {
      setCreateInheritedBio(null);
    }
  };

  const handleEditEmployeeChange = (empId) => {
    setEditEmployeeId(empId);
    if (!empId) {
      setEditInheritedBio(null);
      return;
    }
    const emp = employees.find(e => String(e.id) === String(empId));
    const userWithBio = users.find(u => String(u.employee_id) === String(empId) && u.id !== editingUser?.id && (u.face_photo || u.fingerprint_credential));
    const face = emp?.existing_face_photo || userWithBio?.face_photo || null;
    const fp = emp?.existing_fingerprint_credential || userWithBio?.fingerprint_credential || null;

    if (face || fp) {
      if (face && !editFacePhoto) setEditFacePhoto(face);
      if (fp && !editFingerprint) setEditFingerprint(fp);
      setEditInheritedBio({
        face: !!face,
        fingerprint: !!fp,
        empName: emp?.name || 'الموظف'
      });
    } else {
      setEditInheritedBio(null);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateError('');

    if (!createName.trim() || !createUsername.trim() || !createPassword.trim()) {
      setCreateError('الاسم واسم المستخدم وكلمة المرور مطلوبة');
      return;
    }

    if (createStartTime === createEndTime) {
      setCreateError('لا يمكن أن يكون موعد الحضور مطابقاً تماماً لموعد الانصراف');
      return;
    }

    setSubmittingCreate(true);
    try {
      const isSalesUser = createRole === 'cashier' || createPermissions.includes('sales');
      const salesDept = isSalesUser && createSalesDeptScope === 'specific' && createSalesDepartment.trim()
        ? createSalesDepartment.trim()
        : null;

      const res = await api.createUser({
        name: createName.trim(),
        username: createUsername.trim(),
        password: createPassword.trim(),
        phone: createPhone.trim(),
        job_title: createJobTitle.trim(),
        role: createRole,
        permissions: createPermissions,
        employee_id: createEmployeeId ? Number(createEmployeeId) : null,
        sales_department: salesDept,
        face_photo: createFacePhoto,
        fingerprint_credential: createFingerprint,
        work_start_time: createStartTime || '09:00',
        work_end_time: createEndTime || '17:00'
      });

      if (res.success) {
        setIsCreateOpen(false);
        await loadUsers();
      } else {
        setCreateError(res.message || 'فشل إنشاء الحساب');
      }
    } catch (err) {
      setCreateError(err.message || 'خطأ في الاتصال');
    } finally {
      setSubmittingCreate(false);
    }
  };

  // Handle Open Edit
  const handleOpenEdit = (user) => {
    setEditingUser(user);
    setEditName(user.name || '');
    setEditUsername(user.username || '');
    setEditPhone(user.phone || '');
    setEditJobTitle(user.job_title || '');
    setEditRole(user.role || 'custom');
    setEditStatus(user.status || 'active');
    setEditPassword('');
    setEditPermissions(user.permissions || []);
    setEditEmployeeId(user.employee_id ? String(user.employee_id) : '');
    setEditSalesDeptScope(user.sales_department ? 'specific' : 'all');
    setEditSalesDepartment(user.sales_department || '');

    let face = user.face_photo || null;
    let fp = user.fingerprint_credential || null;
    let inherited = null;

    if (user.employee_id) {
      const emp = employees.find(e => String(e.id) === String(user.employee_id));
      const otherUserWithBio = users.find(u => String(u.employee_id) === String(user.employee_id) && u.id !== user.id && (u.face_photo || u.fingerprint_credential));
      const altFace = emp?.existing_face_photo || otherUserWithBio?.face_photo || null;
      const altFp = emp?.existing_fingerprint_credential || otherUserWithBio?.fingerprint_credential || null;
      
      if (!face && altFace) {
        face = altFace;
        inherited = { face: true, empName: emp?.name || 'الموظف' };
      }
      if (!fp && altFp) {
        fp = altFp;
        inherited = { ...inherited, fingerprint: true, empName: emp?.name || 'الموظف' };
      }
    }

    setEditFacePhoto(face);
    setEditFingerprint(fp);
    setEditInheritedBio(inherited);
    setEditStartTime(user.work_start_time || '09:00');
    setEditEndTime(user.work_end_time || '17:00');
    setEditError('');
    setIsEditOpen(true);
  };

  const handleSelectEditPreset = (presetKey) => {
    setEditRole(presetKey);
    const preset = ROLE_PRESETS[presetKey];
    if (preset && presetKey !== 'custom') {
      setEditPermissions(preset.permissions);
    }
  };

  const toggleEditPermission = (permId) => {
    setEditPermissions(prev => {
      if (prev.includes(permId)) {
        return prev.filter(p => p !== permId);
      } else {
        return [...prev, permId];
      }
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingUser) return;

    if (!editName.trim() || !editUsername.trim()) {
      setEditError('الاسم الكامل واسم الدخول (Username) مطلوبان');
      return;
    }

    if (editStartTime === editEndTime) {
      setEditError('لا يمكن أن يكون موعد الحضور مطابقاً تماماً لموعد الانصراف');
      return;
    }

    setSubmittingEdit(true);
    setEditError('');

    try {
      const isSalesUser = editRole === 'cashier' || editPermissions.includes('sales');
      const salesDept = isSalesUser && editSalesDeptScope === 'specific' && editSalesDepartment.trim()
        ? editSalesDepartment.trim()
        : null;

      const res = await api.updateUser(editingUser.id, {
        name: editName.trim(),
        username: editUsername.trim(),
        phone: editPhone.trim(),
        job_title: editJobTitle.trim(),
        role: editRole,
        status: editStatus,
        permissions: editPermissions,
        password: editPassword.trim() || undefined,
        employee_id: editEmployeeId ? Number(editEmployeeId) : null,
        sales_department: salesDept,
        face_photo: editFacePhoto,
        fingerprint_credential: editFingerprint,
        work_start_time: editStartTime || '09:00',
        work_end_time: editEndTime || '17:00'
      });

      if (res.success) {
        setIsEditOpen(false);
        await loadUsers();
        if (currentUser && Number(editingUser.id) === Number(currentUser.id) && refreshUser) {
          refreshUser();
        }
      } else {
        setEditError(res.message || 'فشل تحديث بيانات الحساب');
      }
    } catch (err) {
      setEditError(err.message || 'خطأ في الاتصال');
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleDeleteUser = async (user) => {
    if (!window.confirm(`هل أنت متأكد من حذف أو تعطيل حساب المستخدم (${user.name})؟`)) {
      return;
    }

    try {
      const res = await api.deleteUser(user.id);
      if (res.success) {
        await loadUsers();
      } else {
        alert(res.message || 'فشل حذف الحساب');
      }
    } catch (err) {
      alert(err.message || 'خطأ في الاتصال');
    }
  };

  // Stats
  const totalCount = users.length;
  const activeCount = users.filter(u => u.status === 'active').length;
  const adminCount = users.filter(u => u.role === 'admin').length;
  const cashierCount = users.filter(u => u.role === 'cashier' || u.job_title?.includes('كاشير')).length;
  const repCount = users.filter(u => u.role === 'rep').length;

  return (
    <div className="space-y-6 animate-fade-in pb-16">
      <PasswordResetRequestsPanel />
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-xs">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">إدارة الحسابات والمهام والصلاحيات</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              إنشاء حسابات الموظفين، تعيين قوالب الأدوار، وتخصيص صلاحيات كل شاشة بدقة
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadUsers}
            className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
            title="تحديث"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            onClick={handleOpenCreate}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm rounded-2xl shadow-md shadow-indigo-500/25 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إنشاء حساب جديد</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 block">إجمالي الحسابات</span>
          <span className="text-xl font-black text-slate-900 font-mono mt-1 block">{totalCount}</span>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 block">الحسابات النشطة</span>
          <span className="text-xl font-black text-emerald-600 font-mono mt-1 block">{activeCount}</span>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 block">المدراء (Admin)</span>
          <span className="text-xl font-black text-purple-700 font-mono mt-1 block">{adminCount}</span>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 block">كاشير ومبيعات</span>
          <span className="text-xl font-black text-blue-600 font-mono mt-1 block">{cashierCount}</span>
        </div>

        <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-[11px] font-bold text-slate-500 block">مناديب وفنيين</span>
          <span className="text-xl font-black text-amber-600 font-mono mt-1 block">{repCount}</span>
        </div>
      </div>

      {/* 3. Search & Filters */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute right-3.5 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="بحث بالاسم، اسم الدخول، رقم الهاتف، أو المسمى الوظيفي..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pr-10 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
          >
            <option value="all">كل الأدوار</option>
            <option value="admin">مدير عام (Admin)</option>
            <option value="cashier">كاشير ومبيعات</option>
            <option value="warehouse">أمين مخزن</option>
            <option value="accountant">محاسب مالي</option>
            <option value="supervisor">مشرف تشغيل</option>
            <option value="rep">مندوب مبيعات</option>
            <option value="custom">مخصص</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
          >
            <option value="all">كل الحالات</option>
            <option value="active">نشط فقط</option>
            <option value="inactive">معطل فقط</option>
          </select>
        </div>
      </div>

      {/* 4. Users Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs font-bold">جاري تحميل قائمة الحسابات...</div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-12 text-center">
            <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <div className="text-sm font-bold text-slate-700">لا توجد حسابات تطابق شروط البحث</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200/80">
                <tr>
                  <th className="py-3 px-4">الموظف / صاحب الحساب</th>
                  <th className="py-3 px-4">اسم الدخول</th>
                  <th className="py-3 px-4">المسمى الوظيفي والدور</th>
                  <th className="py-3 px-4">الهاتف</th>
                  <th className="py-3 px-4 text-center">الدوام والبصمة</th>
                  <th className="py-3 px-4 text-center">الصلاحيات الممنوحة</th>
                  <th className="py-3 px-4 text-center">الحالة</th>
                  <th className="py-3 px-4 text-center">آخر ظهور</th>
                  <th className="py-3 px-4 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map(u => {
                  const isAdmin = u.role === 'admin';
                  const permsCount = isAdmin ? 'كل الصلاحيات (كامل)' : (u.permissions?.length || 0);

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs ${
                            isAdmin ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-700'
                          }`}>
                            {u.name ? u.name.charAt(0) : 'U'}
                          </div>
                          <div>
                            <div>{u.name}</div>
                            {u.employee_name && (
                              <div className="flex items-center gap-1 text-[11px] text-indigo-600 font-bold mt-0.5">
                                <UserCheck className="w-3 h-3 text-indigo-500" />
                                <span>تابع للموظف: {u.employee_name} ({u.employee_code})</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono font-bold text-slate-700">
                        {u.username}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-800">{u.job_title || 'موظف'}</div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md inline-block ${
                            isAdmin ? 'bg-purple-50 text-purple-700 border border-purple-200' :
                            u.role === 'cashier' ? 'bg-blue-50 text-blue-700' :
                            u.role === 'rep' ? 'bg-amber-50 text-amber-700' :
                            'bg-slate-100 text-slate-600'
                          }`}>
                            {ROLE_PRESETS[u.role]?.label || u.role}
                          </span>
                          {u.sales_department ? (
                            <span className="text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold px-1.5 py-0.5 rounded-md inline-flex items-center gap-1">
                              <span>🏷️ قسم:</span>
                              <span className="font-black">{u.sales_department}</span>
                            </span>
                          ) : (u.role === 'cashier' || (u.permissions && u.permissions.includes('sales'))) ? (
                            <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-md">
                              (المبيعات إجمالاً)
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-600">
                        {u.phone || '—'}
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <div className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-bold">
                            {formatTime12hAr(u.work_start_time || '09:00')} - {formatTime12hAr(u.work_end_time || '17:00')}
                            {isOvernightShift(u.work_start_time || '09:00', u.work_end_time || '17:00') ? ' (+1)' : ''}
                          </div>
                          <div className="flex items-center gap-1">
                            <span
                              title={u.face_photo ? "بصمة الوجه مسجلة" : "بدون بصمة وجه"}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-0.5 ${
                                u.face_photo 
                                  ? "bg-purple-50 text-purple-700 border border-purple-200" 
                                  : "bg-slate-100 text-slate-400"
                              }`}
                            >
                              <Camera className="w-3 h-3" />
                              <span>{u.face_photo ? "وجه ✓" : "وجه —"}</span>
                            </span>
                            <span
                              title={u.fingerprint_credential ? "بصمة الإصبع مسجلة" : "بدون بصمة إصبع"}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-0.5 ${
                                u.fingerprint_credential 
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200" 
                                  : "bg-slate-100 text-slate-400"
                              }`}
                            >
                              <Fingerprint className="w-3 h-3" />
                              <span>{u.fingerprint_credential ? "إصبع ✓" : "إصبع —"}</span>
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold font-mono inline-block ${
                          isAdmin ? 'bg-purple-50 text-purple-700 font-sans' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {isAdmin ? '👑 مدير عام (شامل)' : `${permsCount} صلاحيات`}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          u.status === 'active' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700'
                        }`}>
                          {u.status === 'active' ? 'نشط ✓' : 'معطل'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center text-slate-400 font-mono text-[11px]">
                        {u.last_active ? new Date(u.last_active).toLocaleString('ar-EG') : 'لم يدخل بعد'}
                      </td>

                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleOpenEdit(u)}
                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1"
                            title="تعديل الحساب وتخصيص الصلاحيات"
                          >
                            <Edit className="w-3.5 h-3.5" />
                            <span>تعديل</span>
                          </button>

                          <button
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-xl transition-colors cursor-pointer"
                            title="تعطيل / حذف الحساب"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* MODAL 1: CREATE USER WITH ROLE PRESETS & PERMISSIONS      */}
      {/* ========================================================= */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="إنشاء حساب مستخدم وتعيين الصلاحيات"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {createError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{createError}</span>
            </div>
          )}

          {/* User Basic Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">الاسم بالكامل *</label>
              <input
                type="text"
                required
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="مثال: أحمد عبد الله"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">اسم الدخول (Username) *</label>
              <input
                type="text"
                required
                value={createUsername}
                onChange={(e) => setCreateUsername(e.target.value)}
                placeholder="مثال: ahmed_pos"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">كلمة المرور *</label>
              <input
                type="password"
                required
                value={createPassword}
                onChange={(e) => setCreatePassword(e.target.value)}
                placeholder="كلمة مرور قوية..."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">رقم الهاتف (اختياري)</label>
              <input
                type="tel"
                value={createPhone}
                onChange={(e) => setCreatePhone(e.target.value)}
                placeholder="01012345678"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-slate-700 block mb-1">المسمى الوظيفي</label>
              <input
                type="text"
                value={createJobTitle}
                onChange={(e) => setCreateJobTitle(e.target.value)}
                placeholder="مثال: مسؤول كاشير المعرض الرئيسي"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center justify-between">
                <span>الموظف صاحب هذا الحساب (لربط الراتب والعمولات التلقائية)</span>
                <span className="text-[10px] text-slate-400 font-normal">يمكن لموظف واحد امتلاك عدة حسابات</span>
              </label>
              <select
                value={createEmployeeId}
                onChange={(e) => handleCreateEmployeeChange(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              >
                <option value="">-- بدون ربط بموظف (حساب عام / إداري) --</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.code}) — {emp.job_title || 'موظف'} — {emp.salary_type === 'fixed' ? 'راتب ثابت' : emp.salary_type === 'commission' ? 'عمولة فقط' : 'ثابت + عمولة'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Biometrics & Shift Section */}
          <BiometricEnrollmentSection
            facePhoto={createFacePhoto}
            onFacePhotoChange={setCreateFacePhoto}
            fingerprintCredential={createFingerprint}
            onFingerprintChange={setCreateFingerprint}
            startTime={createStartTime}
            onStartTimeChange={setCreateStartTime}
            endTime={createEndTime}
            onEndTimeChange={setCreateEndTime}
            inherited={!!createInheritedBio}
            inheritedMessage={createInheritedBio ? `تم استيراد ${createInheritedBio.face ? 'بصمة الوجه ✓' : ''} ${createInheritedBio.face && createInheritedBio.fingerprint ? 'و' : ''} ${createInheritedBio.fingerprint ? 'بصمة الإصبع ✓' : ''} تلقائياً من الحساب المسجل مسبقاً للموظف (${createInheritedBio.empName}). لن يُطلب منه تسجيلها مجدداً.` : ''}
          />

          {/* Quick Preset Buttons */}
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              <span>اختر قالب الدور السريع (لتحديد الصلاحيات تلقائياً):</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries(ROLE_PRESETS).map(([key, p]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSelectCreatePreset(key)}
                  className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                    createRole === key 
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-900 shadow-xs ring-2 ring-indigo-500/20' 
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold">{p.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">{p.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Cashier Sales Scope Selection (when cashier role or sales permission is active) */}
          {(createRole === 'cashier' || createPermissions.includes('sales')) && (
            <div className="p-3.5 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl space-y-2.5 animate-fade-in">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                  <ShoppingCart className="w-4 h-4 text-indigo-600" />
                  <span>نطاق مبيعات الكاشير المصرح به:</span>
                </label>
                <span className="text-[11px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded-lg border border-indigo-200">
                  {createSalesDeptScope === 'all' ? 'المبيعات إجمالاً (كافة الأقسام)' : (createSalesDepartment || 'قسم محدد')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCreateSalesDeptScope('all')}
                  className={`p-2 rounded-xl border text-center text-xs font-bold transition-all cursor-pointer ${
                    createSalesDeptScope === 'all'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  🏢 المبيعات إجمالاً (كافة الأقسام)
                </button>

                <button
                  type="button"
                  onClick={() => setCreateSalesDeptScope('specific')}
                  className={`p-2 rounded-xl border text-center text-xs font-bold transition-all cursor-pointer ${
                    createSalesDeptScope === 'specific'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  🏷️ قسم معين من المبيعات
                </button>
              </div>

              {createSalesDeptScope === 'specific' && (
                <div className="pt-2 border-t border-blue-200/60 animate-fade-in space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700 block">
                    حدد القسم أو التصنيف المسموح للكاشير ببيعه:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={createSalesDepartment}
                      onChange={(e) => setCreateSalesDepartment(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">-- اختر من الأقسام المسجلة --</option>
                      {departmentsList.map((dept, i) => (
                        <option key={i} value={dept}>{dept}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={createSalesDepartment}
                      onChange={(e) => setCreateSalesDepartment(e.target.value)}
                      placeholder="أو اكتب اسم القسم / التصنيف..."
                      className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500">
                    * عند تحديد قسم، لن يتمكن الكاشير من بيع أي منتجات تتبع أقساماً أخرى في شاشة نقطة البيع POS.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Granular Permissions Checkboxes */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800">
              <div className="flex items-center gap-2">
                <span>تخصيص صلاحيات شاشات النظام المتاحة لهذا الحساب:</span>
                {createRole === 'custom' && (
                  <span className="px-2 py-0.5 bg-amber-50 text-amber-700 text-[10px] font-bold rounded-md border border-amber-200">
                    مخصص (حسب اختيارك)
                  </span>
                )}
              </div>
              <span className="text-indigo-600 font-mono">({createPermissions.length} صلاحيات مفعلة)</span>
            </div>

              <div className="space-y-3 max-h-[220px] overflow-y-auto pr-1">
                {SYSTEM_PERMISSIONS.map((group, gi) => (
                  <div key={gi} className="bg-slate-50 p-3 rounded-2xl border border-slate-200/70 space-y-2">
                    <div className="text-xs font-black text-slate-700">{group.category}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {group.items.map(item => {
                        const checked = createPermissions.includes(item.id);
                        const Icon = item.icon;
                        return (
                          <label
                            key={item.id}
                            className={`flex items-center gap-2 p-2 rounded-xl border text-xs cursor-pointer select-none transition-all ${
                              checked 
                                ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-bold' 
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCreatePermission(item.id)}
                              className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
                            />
                            <Icon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span>{item.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submittingCreate}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submittingCreate ? 'جاري الإنشاء...' : 'حفظ وإنشاء الحساب'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* ========================================================= */}
      {/* MODAL 2: EDIT USER & PERMISSIONS                          */}
      {/* ========================================================= */}
      <Modal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={editingUser ? `تعديل حساب (${editingUser.name})` : 'تعديل الحساب'}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{editError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">الاسم بالكامل</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">المسمى الوظيفي</label>
              <input
                type="text"
                value={editJobTitle}
                onChange={(e) => setEditJobTitle(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">رقم الهاتف</label>
              <input
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">حالة الحساب</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
              >
                <option value="active">نشط (مسموح بالدخول) ✓</option>
                <option value="inactive">معطل (محظور من الدخول) ✕</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">اسم الدخول (Username) *</label>
              <input
                type="text"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                placeholder="مثال: admin أو ahmed"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">تعيين كلمة مرور جديدة (اتركه فارغاً للإبقاء على الحالية)</label>
              <input
                type="password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="اكتب كلمة مرور جديدة فقط إذا أردت تغييرها..."
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center justify-between">
                <span>الموظف صاحب هذا الحساب (لربط الراتب والعمولات التلقائية)</span>
                <span className="text-[10px] text-slate-400 font-normal">يمكن لموظف واحد امتلاك عدة حسابات</span>
              </label>
              <select
                value={editEmployeeId}
                onChange={(e) => handleEditEmployeeChange(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
              >
                <option value="">-- بدون ربط بموظف (حساب عام / إداري) --</option>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.code}) — {emp.job_title || 'موظف'} — {emp.salary_type === 'fixed' ? 'راتب ثابت' : emp.salary_type === 'commission' ? 'عمولة فقط' : 'ثابت + عمولة'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Biometrics & Shift Section */}
          <BiometricEnrollmentSection
            facePhoto={editFacePhoto}
            onFacePhotoChange={setEditFacePhoto}
            fingerprintCredential={editFingerprint}
            onFingerprintChange={setEditFingerprint}
            startTime={editStartTime}
            onStartTimeChange={setEditStartTime}
            endTime={editEndTime}
            onEndTimeChange={setEditEndTime}
            inherited={!!editInheritedBio}
            inheritedMessage={editInheritedBio ? `تم استيراد ${editInheritedBio.face ? 'بصمة الوجه ✓' : ''} ${editInheritedBio.face && editInheritedBio.fingerprint ? 'و' : ''} ${editInheritedBio.fingerprint ? 'بصمة الإصبع ✓' : ''} تلقائياً من الحساب المسجل مسبقاً للموظف (${editInheritedBio.empName}).` : ''}
          />

          {editingUser?.role === 'admin' ? (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
              <span>👑 هذا الحساب بصلاحية المدير العام (يمتلك كافة صلاحيات النظام تلقائياً، ويمكنك تغيير اسم الدخول وكلمة المرور بحرية).</span>
            </div>
          ) : (
            <>
              {/* Quick Preset Buttons for Edit */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">تغيير قالب الدور:</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {Object.entries(ROLE_PRESETS).map(([key, p]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleSelectEditPreset(key)}
                      className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                        editRole === key 
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-900 shadow-xs ring-2 ring-indigo-500/20' 
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="text-xs font-bold">{p.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Cashier Sales Scope Selection for Edit (when cashier role or sales permission is active) */}
              {(editRole === 'cashier' || editPermissions.includes('sales')) && (
                <div className="p-3.5 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl space-y-2.5 animate-fade-in">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                      <ShoppingCart className="w-4 h-4 text-indigo-600" />
                      <span>نطاق مبيعات الكاشير المصرح به:</span>
                    </label>
                    <span className="text-[11px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded-lg border border-indigo-200">
                      {editSalesDeptScope === 'all' ? 'المبيعات إجمالاً (كافة الأقسام)' : (editSalesDepartment || 'قسم محدد')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditSalesDeptScope('all')}
                      className={`p-2 rounded-xl border text-center text-xs font-bold transition-all cursor-pointer ${
                        editSalesDeptScope === 'all'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      🏢 المبيعات إجمالاً (كافة الأقسام)
                    </button>

                    <button
                      type="button"
                      onClick={() => setEditSalesDeptScope('specific')}
                      className={`p-2 rounded-xl border text-center text-xs font-bold transition-all cursor-pointer ${
                        editSalesDeptScope === 'specific'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      🏷️ قسم معين من المبيعات
                    </button>
                  </div>

                  {editSalesDeptScope === 'specific' && (
                    <div className="pt-2 border-t border-blue-200/60 animate-fade-in space-y-1.5">
                      <label className="text-[11px] font-bold text-slate-700 block">
                        حدد القسم أو التصنيف المسموح للكاشير ببيعه:
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={editSalesDepartment}
                          onChange={(e) => setEditSalesDepartment(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="">-- اختر من الأقسام المسجلة --</option>
                          {departmentsList.map((dept, i) => (
                            <option key={i} value={dept}>{dept}</option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={editSalesDepartment}
                          onChange={(e) => setEditSalesDepartment(e.target.value)}
                          placeholder="أو اكتب اسم القسم / التصنيف..."
                          className="w-full px-3 py-2 bg-white border border-indigo-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <p className="text-[10px] text-slate-500">
                        * عند تحديد قسم، لن يتمكن الكاشير من بيع أي منتجات تتبع أقساماً أخرى في شاشة نقطة البيع POS.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Granular Permissions Checkboxes */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                  <div className="flex items-center gap-2">
                    <span>تعديل شاشات النظام المصرح بها:</span>
                    {editRole === 'custom' && (
                      <span className="px-2 py-0.5 bg-amber-50 text-amber-700 text-[10px] font-bold rounded-md border border-amber-200">
                        مخصص (حسب اختيارك)
                      </span>
                    )}
                  </div>
                  <span className="text-indigo-600 font-mono">({editPermissions.length} صلاحيات)</span>
                </div>

                  <div className="space-y-3 max-h-[220px] overflow-y-auto pr-1">
                    {SYSTEM_PERMISSIONS.map((group, gi) => (
                      <div key={gi} className="bg-slate-50 p-3 rounded-2xl border border-slate-200/70 space-y-2">
                        <div className="text-xs font-black text-slate-700">{group.category}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {group.items.map(item => {
                            const checked = editPermissions.includes(item.id);
                            const Icon = item.icon;
                            return (
                              <label
                                key={item.id}
                                className={`flex items-center gap-2 p-2 rounded-xl border text-xs cursor-pointer select-none transition-all ${
                                  checked 
                                    ? 'bg-indigo-50 border-indigo-300 text-indigo-900 font-bold' 
                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleEditPermission(item.id)}
                                  className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
                                />
                                <Icon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <span>{item.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsEditOpen(false)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submittingEdit}
              className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submittingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
}
