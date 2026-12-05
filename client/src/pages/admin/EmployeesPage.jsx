import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, UserPlus, Search, Phone, CreditCard, DollarSign, 
  Calendar, Eye, Edit2, Trash2, CheckCircle2, AlertCircle, 
  Building2, Percent, Briefcase, FileText, Printer, Camera,
  Shield, X, ChevronDown, Check, UserCheck, Layers, Wrench,
  Coins, AlertTriangle, MinusCircle, Clock, Umbrella, Award,
  ArrowDownLeft, Sparkles, RefreshCw, Plus, ExternalLink
} from 'lucide-react';
import { api } from '../../services/api';
import Modal from '../../components/Modal';
import SearchableSelect from '../../components/SearchableSelect';
import { useDebounce } from '../../hooks/useDebounce';
import { compressImageFile } from '../../utils/imageCompress';
import { escapeHtml } from '../../utils/htmlSanitizer';

export default function EmployeesPage() {
  const [employees, setEmployees] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [salaryTypeFilter, setSalaryTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    code: '',
    national_id: '',
    national_id_image: '',
    phone: '',
    job_title: '',
    salary_type: 'fixed', // 'fixed' | 'commission' | 'fixed_and_commission'
    basic_salary: '',
    commission_target: 'all_sales', // 'all_sales' | 'department_sales' | 'work_orders' | 'both' | 'department_sales_and_work_orders'
    commission_calculation_base: 'sales', // 'sales' | 'profit'
    target_department: '',
    sales_commission_percentage: '',
    work_order_commission_type: 'percentage', // 'percentage' | 'fixed_amount'
    work_order_commission_value: '',
    allowed_leave_days: 21,
    notes: ''
  });
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Statement / Payroll Modal State
  const [statementModalOpen, setStatementModalOpen] = useState(false);
  const [selectedEmpForStatement, setSelectedEmpForStatement] = useState(null);
  const [statementData, setStatementData] = useState(null);
  const [statementMonth, setStatementMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [loadingStatement, setLoadingStatement] = useState(false);
  const [statementTab, setStatementTab] = useState('all'); // 'all' | 'commissions' | 'advances' | 'deductions'

  // Advances Modal State
  const [advancesModalOpen, setAdvancesModalOpen] = useState(false);
  const [selectedEmpForAdvances, setSelectedEmpForAdvances] = useState(null);
  const [advancesList, setAdvancesList] = useState([]);
  const [loadingAdvances, setLoadingAdvances] = useState(false);
  const [advanceForm, setAdvanceForm] = useState({
    amount: '',
    advance_date: new Date().toISOString().slice(0, 10),
    reason: '',
    notes: ''
  });
  const [advanceError, setAdvanceError] = useState('');
  const [submittingAdvance, setSubmittingAdvance] = useState(false);

  // Deductions & Penalties Modal State
  const [deductionsModalOpen, setDeductionsModalOpen] = useState(false);
  const [selectedEmpForDeductions, setSelectedEmpForDeductions] = useState(null);
  const [deductionsList, setDeductionsList] = useState([]);
  const [loadingDeductions, setLoadingDeductions] = useState(false);
  const [deductionForm, setDeductionForm] = useState({
    deduction_type: 'delay', // 'delay', 'absence', 'penalty', 'damage', 'other'
    days_deducted: '',
    amount: '',
    reason: '',
    deduction_date: new Date().toISOString().slice(0, 10),
    notes: ''
  });
  const [deductionError, setDeductionError] = useState('');
  const [submittingDeduction, setSubmittingDeduction] = useState(false);

  // Leaves Modal State
  const [leavesModalOpen, setLeavesModalOpen] = useState(false);
  const [selectedEmpForLeaves, setSelectedEmpForLeaves] = useState(null);
  const [leavesList, setLeavesList] = useState([]);
  const [leavesSummary, setLeavesSummary] = useState({ allowed_days: 21, used_days: 0, remaining_days: 21 });
  const [loadingLeaves, setLoadingLeaves] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
    days_count: 1,
    leave_type: 'annual', // 'annual', 'sick', 'emergency', 'unpaid'
    reason: '',
    notes: ''
  });
  const [leaveError, setLeaveError] = useState('');
  const [submittingLeave, setSubmittingLeave] = useState(false);

  // National ID Card Image Preview Modal
  const [previewIdImage, setPreviewIdImage] = useState(null);

  // Manage Linked Accounts Modal State
  const [linkedAccountsModalOpen, setLinkedAccountsModalOpen] = useState(false);
  const [selectedEmpForAccounts, setSelectedEmpForAccounts] = useState(null);
  const [allUsersList, setAllUsersList] = useState([]);
  const [loadingAllUsers, setLoadingAllUsers] = useState(false);
  const [selectedUserToLink, setSelectedUserToLink] = useState('');
  const [linkingAccount, setLinkingAccount] = useState(false);
  const [unlinkingUserId, setUnlinkingUserId] = useState(null);
  const [linkedAccountsError, setLinkedAccountsError] = useState('');
  const [linkedAccountsSuccess, setLinkedAccountsSuccess] = useState('');

  const loadData = async () => {
    try {
      setLoading(true);
      const [empRes, catRes] = await Promise.all([
        api.getEmployees(),
        api.getCategories().catch(() => ({ success: false, categories: [] }))
      ]);
      if (empRes.success) setEmployees(empRes.employees || []);
      if (catRes?.success) setCategories(catRes.categories || []);
    } catch (err) {
      console.error('Error loading employees data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenAdd = () => {
    setEditingEmployee(null);
    setFormData({
      name: '',
      code: '',
      national_id: '',
      national_id_image: '',
      phone: '',
      job_title: '',
      salary_type: 'fixed',
      basic_salary: '',
      commission_target: 'all_sales',
      commission_calculation_base: 'sales',
      target_department: '',
      sales_commission_percentage: '',
      work_order_commission_type: 'percentage',
      work_order_commission_value: '',
      allowed_leave_days: 21,
      notes: ''
    });
    setFormError('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (emp) => {
    setEditingEmployee(emp);
    setFormData({
      name: emp.name || '',
      code: emp.code || '',
      national_id: emp.national_id || '',
      national_id_image: emp.national_id_image || '',
      phone: emp.phone || '',
      job_title: emp.job_title || '',
      salary_type: emp.salary_type || 'fixed',
      basic_salary: emp.basic_salary !== undefined ? emp.basic_salary : '',
      commission_target: emp.commission_target || 'all_sales',
      commission_calculation_base: emp.commission_calculation_base || 'sales',
      target_department: emp.target_department || '',
      sales_commission_percentage: emp.sales_commission_percentage !== undefined ? emp.sales_commission_percentage : '',
      work_order_commission_type: emp.work_order_commission_type || 'percentage',
      work_order_commission_value: emp.work_order_commission_value !== undefined ? emp.work_order_commission_value : '',
      allowed_leave_days: emp.allowed_leave_days !== undefined ? emp.allowed_leave_days : 21,
      notes: emp.notes || ''
    });
    setFormError('');
    setIsModalOpen(true);
  };

  // Image Upload handler
  const handleImageFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      setFormError('حجم صورة البطاقة يجب ألا يتجاوز 15 ميجابايت');
      return;
    }

    try {
      const compressedDataUrl = await compressImageFile(file, 1200, 0.8);
      setFormData(prev => ({ ...prev, national_id_image: compressedDataUrl }));
    } catch (err) {
      setFormError(err.message || 'فشل في قراءة الصورة');
    }
  };

  // Index of current editing employee in employees list
  const currentEmpIndex = useMemo(() => {
    if (!editingEmployee || !employees || employees.length === 0) return -1;
    return employees.findIndex(e => e.id === editingEmployee.id);
  }, [editingEmployee, employees]);

  // Previous employee target
  const previousEmployeeTarget = useMemo(() => {
    if (!employees || employees.length === 0) return null;
    if (!editingEmployee) {
      // On new employee form: previous employee is the last employee added
      return employees[employees.length - 1];
    }
    // On existing employee: previous employee is the one before it in array
    if (currentEmpIndex > 0) {
      return employees[currentEmpIndex - 1];
    }
    return null;
  }, [employees, editingEmployee, currentEmpIndex]);

  const isPreviousDisabled = !previousEmployeeTarget;

  const handlePreviousEmployee = () => {
    if (!previousEmployeeTarget) return;
    setSaveSuccessMsg('');
    handleOpenEdit(previousEmployeeTarget);
  };

  const handleSwitchToNew = () => {
    setSaveSuccessMsg('');
    handleOpenAdd();
  };

  const validateEmployeeForm = () => {
    if (!formData.name.trim()) {
      setFormError('يرجى إدخال اسم الموظف');
      return false;
    }

    const cleanNid = String(formData.national_id || '').trim();
    if (!cleanNid) {
      setFormError('يرجى إدخال الرقم القومي للموظف');
      return false;
    }

    if (cleanNid.length !== 14 || !/^\d{14}$/.test(cleanNid)) {
      setFormError('الرقم القومي غير صحيح؛ يجب أن يتكون من 14 رقماً دقيقاً بدون مسافات أو حروف');
      return false;
    }
    return true;
  };

  const buildEmployeePayload = () => {
    const cleanNid = String(formData.national_id || '').trim();
    return {
      name: formData.name.trim(),
      code: formData.code.trim() || undefined,
      national_id: cleanNid,
      national_id_image: formData.national_id_image || '',
      phone: formData.phone.trim(),
      job_title: formData.job_title.trim(),
      salary_type: formData.salary_type,
      basic_salary: Number(formData.basic_salary) || 0,
      commission_target: formData.commission_target,
      commission_calculation_base: formData.commission_calculation_base || 'sales',
      target_department: formData.target_department.trim(),
      sales_commission_percentage: Number(formData.sales_commission_percentage) || 0,
      work_order_commission_type: formData.work_order_commission_type,
      work_order_commission_value: Number(formData.work_order_commission_value) || 0,
      allowed_leave_days: Number(formData.allowed_leave_days) || 21,
      notes: formData.notes.trim()
    };
  };

  const handleSaveAndNext = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setFormError('');
    setSaveSuccessMsg('');

    if (!validateEmployeeForm()) return;

    setSubmitting(true);
    try {
      const payload = buildEmployeePayload();

      if (editingEmployee) {
        const res = await api.updateEmployee(editingEmployee.id, payload);
        if (res.success) {
          const updatedName = formData.name;
          const freshRes = await api.getEmployees();
          const freshList = freshRes.employees || [];
          setEmployees(freshList);

          const idx = freshList.findIndex(emp => emp.id === editingEmployee.id);
          if (idx !== -1 && idx < freshList.length - 1) {
            const nextEmp = freshList[idx + 1];
            handleOpenEdit(nextEmp);
            setSaveSuccessMsg(`تم تحديث بيانات الموظف (${updatedName}) بنجاح. انتقلت للموظف التالي في السجل.`);
          } else {
            handleOpenAdd();
            setSaveSuccessMsg(`تم تحديث الموظف (${updatedName}) بنجاح! جاهز الآن لإضافة موظف جديد.`);
          }
        } else {
          setFormError(res.message || 'فشل تحديث بيانات الموظف');
        }
      } else {
        const res = await api.createEmployee(payload);
        if (res.success) {
          const savedName = formData.name;
          const freshRes = await api.getEmployees();
          const freshList = freshRes.employees || [];
          setEmployees(freshList);

          handleOpenAdd();
          setSaveSuccessMsg(`✅ تم حفظ الموظف "${savedName}" بنجاح! تم تفريغ النموذج لإضافة الموظف التالي مباشرة.`);
        } else {
          setFormError(res.message || 'فشل إضافة الموظف');
        }
      }
    } catch (err) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ بيانات الموظف');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveAndClose = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setFormError('');
    setSaveSuccessMsg('');

    if (!validateEmployeeForm()) return;

    setSubmitting(true);
    try {
      const payload = buildEmployeePayload();

      if (editingEmployee) {
        const res = await api.updateEmployee(editingEmployee.id, payload);
        if (res.success) {
          setIsModalOpen(false);
          setEditingEmployee(null);
          await loadData();
        } else {
          setFormError(res.message || 'فشل تحديث بيانات الموظف');
        }
      } else {
        const res = await api.createEmployee(payload);
        if (res.success) {
          setIsModalOpen(false);
          setEditingEmployee(null);
          await loadData();
        } else {
          setFormError(res.message || 'فشل إضافة الموظف');
        }
      }
    } catch (err) {
      setFormError(err.message || 'حدث خطأ أثناء حفظ بيانات الموظف');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = handleSaveAndNext;

  const handleDeleteEmployee = async (emp) => {
    if (!window.confirm(`هل أنت متأكد من حذف أو تعطيل حساب الموظف (${emp.name})؟`)) return;
    try {
      const res = await api.deleteEmployee(emp.id);
      if (res.success) {
        await loadData();
      } else {
        alert(res.message || 'فشل في حذف الموظف');
      }
    } catch (err) {
      alert(err.message || 'خطأ في الاتصال بالسيرفر');
    }
  };

  // =========================================================================
  // ADVANCES (السلف)
  // =========================================================================
  const handleOpenAdvances = async (emp) => {
    setSelectedEmpForAdvances(emp);
    setAdvanceForm({
      amount: '',
      advance_date: new Date().toISOString().slice(0, 10),
      reason: '',
      notes: ''
    });
    setAdvanceError('');
    setAdvancesModalOpen(true);
    await loadAdvances(emp.id);
  };

  const loadAdvances = async (empId) => {
    try {
      setLoadingAdvances(true);
      const res = await api.getEmployeeAdvances(empId);
      if (res.success) {
        setAdvancesList(res.advances || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingAdvances(false);
    }
  };

  const handleCreateAdvanceSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEmpForAdvances) return;
    setAdvanceError('');

    const amt = Number(advanceForm.amount);
    if (!amt || amt <= 0) {
      setAdvanceError('يرجى إدخال مبلغ سلفة صحيح أكبر من الصفر');
      return;
    }

    setSubmittingAdvance(true);
    try {
      const res = await api.createEmployeeAdvance(selectedEmpForAdvances.id, {
        amount: amt,
        advance_date: advanceForm.advance_date,
        reason: advanceForm.reason.trim(),
        notes: advanceForm.notes.trim()
      });

      if (res.success) {
        setAdvanceForm({
          amount: '',
          advance_date: new Date().toISOString().slice(0, 10),
          reason: '',
          notes: ''
        });
        await loadAdvances(selectedEmpForAdvances.id);
        await loadData();
      } else {
        setAdvanceError(res.message || 'فشل تسجيل السلفة');
      }
    } catch (err) {
      setAdvanceError(err.message || 'خطأ في الاتصال');
    } finally {
      setSubmittingAdvance(false);
    }
  };

  const handleDeleteAdvance = async (advId) => {
    if (!window.confirm('هل أنت متأكد من حذف هذه السلفة؟')) return;
    try {
      const res = await api.deleteEmployeeAdvance(selectedEmpForAdvances.id, advId);
      if (res.success) {
        await loadAdvances(selectedEmpForAdvances.id);
        await loadData();
      }
    } catch (err) {
      alert(err.message);
    }
  };

  // =========================================================================
  // DEDUCTIONS & PENALTIES (الخصومات والجزاءات)
  // =========================================================================
  const handleOpenDeductions = async (emp) => {
    setSelectedEmpForDeductions(emp);
    setDeductionForm({
      deduction_type: 'delay',
      days_deducted: '',
      amount: '',
      reason: '',
      deduction_date: new Date().toISOString().slice(0, 10),
      notes: ''
    });
    setDeductionError('');
    setDeductionsModalOpen(true);
    await loadDeductions(emp.id);
  };

  const loadDeductions = async (empId) => {
    try {
      setLoadingDeductions(true);
      const res = await api.getEmployeeDeductions(empId);
      if (res.success) {
        setDeductionsList(res.deductions || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDeductions(false);
    }
  };

  // Auto-calculate deduction amount from days based on basic salary
  const handleDaysDeductedChange = (daysVal) => {
    const d = parseFloat(daysVal);
    let autoAmt = deductionForm.amount;
    if (!isNaN(d) && d > 0 && selectedEmpForDeductions?.basic_salary) {
      const dailyWage = Number(selectedEmpForDeductions.basic_salary) / 30;
      autoAmt = Math.round(dailyWage * d);
    }
    setDeductionForm(prev => ({
      ...prev,
      days_deducted: daysVal,
      amount: autoAmt
    }));
  };

  const handleCreateDeductionSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEmpForDeductions) return;
    setDeductionError('');

    const amt = Number(deductionForm.amount);
    if (!amt || amt <= 0) {
      setDeductionError('يرجى تحديد مبلغ الخصم بشكل صحيح');
      return;
    }
    if (!deductionForm.reason.trim()) {
      setDeductionError('يرجى كتابة سبب الخصم أو المخالفة');
      return;
    }

    setSubmittingDeduction(true);
    try {
      const res = await api.createEmployeeDeduction(selectedEmpForDeductions.id, {
        deduction_type: deductionForm.deduction_type,
        days_deducted: Number(deductionForm.days_deducted) || 0,
        amount: amt,
        reason: deductionForm.reason.trim(),
        deduction_date: deductionForm.deduction_date,
        notes: deductionForm.notes.trim()
      });

      if (res.success) {
        setDeductionForm({
          deduction_type: 'delay',
          days_deducted: '',
          amount: '',
          reason: '',
          deduction_date: new Date().toISOString().slice(0, 10),
          notes: ''
        });
        await loadDeductions(selectedEmpForDeductions.id);
        await loadData();
      } else {
        setDeductionError(res.message || 'فشل تسجيل الخصم');
      }
    } catch (err) {
      setDeductionError(err.message || 'خطأ في الاتصال');
    } finally {
      setSubmittingDeduction(false);
    }
  };

  const handleDeleteDeduction = async (dedId) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا الخصم؟')) return;
    try {
      const res = await api.deleteEmployeeDeduction(selectedEmpForDeductions.id, dedId);
      if (res.success) {
        await loadDeductions(selectedEmpForDeductions.id);
        await loadData();
      }
    } catch (err) {
      alert(err.message);
    }
  };

  // =========================================================================
  // LEAVES & VACATIONS (الإجازات وتتبع الرصيد)
  // =========================================================================
  const handleOpenLeaves = async (emp) => {
    setSelectedEmpForLeaves(emp);
    setLeaveForm({
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date().toISOString().slice(0, 10),
      days_count: 1,
      leave_type: 'annual',
      reason: '',
      notes: ''
    });
    setLeaveError('');
    setLeavesModalOpen(true);
    await loadLeaves(emp.id);
  };

  const loadLeaves = async (empId) => {
    try {
      setLoadingLeaves(true);
      const res = await api.getEmployeeLeaves(empId);
      if (res.success) {
        setLeavesList(res.leaves || []);
        if (res.summary) setLeavesSummary(res.summary);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingLeaves(false);
    }
  };

  const handleCreateLeaveSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEmpForLeaves) return;
    setLeaveError('');

    const days = Number(leaveForm.days_count);
    if (!days || days <= 0) {
      setLeaveError('يرجى إدخال عدد أيام إجازة صحيح');
      return;
    }

    setSubmittingLeave(true);
    try {
      const res = await api.createEmployeeLeave(selectedEmpForLeaves.id, {
        start_date: leaveForm.start_date,
        end_date: leaveForm.end_date,
        days_count: days,
        leave_type: leaveForm.leave_type,
        reason: leaveForm.reason.trim(),
        notes: leaveForm.notes.trim()
      });

      if (res.success) {
        setLeaveForm({
          start_date: new Date().toISOString().slice(0, 10),
          end_date: new Date().toISOString().slice(0, 10),
          days_count: 1,
          leave_type: 'annual',
          reason: '',
          notes: ''
        });
        await loadLeaves(selectedEmpForLeaves.id);
        await loadData();
      } else {
        setLeaveError(res.message || 'فشل تسجيل الإجازة');
      }
    } catch (err) {
      setLeaveError(err.message || 'خطأ في الاتصال');
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleDeleteLeave = async (leaveId) => {
    if (!window.confirm('هل أنت متأكد من إلغاء هذه الإجازة؟')) return;
    try {
      const res = await api.deleteEmployeeLeave(selectedEmpForLeaves.id, leaveId);
      if (res.success) {
        await loadLeaves(selectedEmpForLeaves.id);
        await loadData();
      }
    } catch (err) {
      alert(err.message);
    }
  };

  // =========================================================================
  // MANAGE LINKED ACCOUNTS (إدارة الحسابات المرتبطة)
  // =========================================================================
  const handleOpenLinkedAccounts = async (emp) => {
    setSelectedEmpForAccounts(emp);
    setSelectedUserToLink('');
    setLinkedAccountsError('');
    setLinkedAccountsSuccess('');
    setLinkedAccountsModalOpen(true);
    try {
      setLoadingAllUsers(true);
      const res = await api.getUsers();
      if (res.success) {
        setAllUsersList(res.users || []);
      }
    } catch (err) {
      console.error('Error fetching users for linkage:', err);
    } finally {
      setLoadingAllUsers(false);
    }
  };

  const handleLinkAccount = async () => {
    if (!selectedUserToLink || !selectedEmpForAccounts) return;
    setLinkingAccount(true);
    setLinkedAccountsError('');
    setLinkedAccountsSuccess('');
    try {
      const res = await api.linkEmployeeAccount(selectedEmpForAccounts.id, selectedUserToLink);
      if (res.success) {
        setLinkedAccountsSuccess(res.message);
        setSelectedUserToLink('');
        setSelectedEmpForAccounts(prev => ({
          ...prev,
          linked_accounts: res.linked_accounts
        }));
        await loadData();
      } else {
        setLinkedAccountsError(res.message || 'فشل ربط الحساب');
      }
    } catch (err) {
      setLinkedAccountsError(err.message || 'خطأ في الاتصال');
    } finally {
      setLinkingAccount(false);
    }
  };

  const handleUnlinkAccount = async (userId) => {
    if (!selectedEmpForAccounts) return;
    if (!window.confirm('هل أنت متأكد من إلغاء ربط هذا الحساب بالموظف؟')) return;
    setUnlinkingUserId(userId);
    setLinkedAccountsError('');
    setLinkedAccountsSuccess('');
    try {
      const res = await api.unlinkEmployeeAccount(selectedEmpForAccounts.id, userId);
      if (res.success) {
        setLinkedAccountsSuccess(res.message);
        setSelectedEmpForAccounts(prev => ({
          ...prev,
          linked_accounts: res.linked_accounts
        }));
        await loadData();
      } else {
        setLinkedAccountsError(res.message || 'فشل إلغاء ربط الحساب');
      }
    } catch (err) {
      setLinkedAccountsError(err.message || 'خطأ في الاتصال');
    } finally {
      setUnlinkingUserId(null);
    }
  };

  // =========================================================================
  // STATEMENT & PRINT SALARY SLIP
  // =========================================================================
  const handleOpenStatement = async (emp, targetMonth = null) => {
    setSelectedEmpForStatement(emp);
    setStatementModalOpen(true);
    setLoadingStatement(true);
    setStatementTab('all');
    const m = targetMonth || statementMonth;

    try {
      const res = await api.getEmployeeStatement(emp.id, m ? `?month=${m}` : '');
      if (res.success) {
        setStatementData(res);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingStatement(false);
    }
  };

  const handleMonthChange = (e) => {
    const newMonth = e.target.value;
    setStatementMonth(newMonth);
    if (selectedEmpForStatement) {
      handleOpenStatement(selectedEmpForStatement, newMonth);
    }
  };

  const handlePrintSalarySlip = () => {
    if (!statementData || !selectedEmpForStatement) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('يرجى السماح بالنوافذ المنبثقة لطباعة قسيمة الراتب');
      return;
    }

    const { employee, summary, commissions = [], advances = [], deductions = [], leave_balance, period } = statementData;

    const commRows = commissions.map((c, i) => `
      <tr>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center;">${i + 1}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0;">${c.transaction_type === 'sale' ? 'مبيعات' : 'أمر شغل'} (${escapeHtml(c.reference_number || c.reference_id)})</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0;">${escapeHtml(c.customer_name || 'عميل نقدي')}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center;">${Number(c.transaction_amount || 0)} ج.م</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center;">${Number(c.commission_rate || 0)}%</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: #16a34a;">+${Number(c.commission_amount || 0)} ج.م</td>
      </tr>
    `).join('');

    const advRows = advances.map((a, i) => `
      <tr>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center;">${i + 1}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0;">${escapeHtml(a.advance_date)}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0;">${escapeHtml(a.reason || 'سلفة نقدية')}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: #dc2626;">-${Number(a.amount || 0)} ج.م</td>
      </tr>
    `).join('');

    const dedRows = deductions.map((d, i) => `
      <tr>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center;">${i + 1}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0;">${escapeHtml(d.deduction_date)}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0;">${escapeHtml(d.reason)} ${Number(d.days_deducted) > 0 ? `(${Number(d.days_deducted)} يوم)` : ''}</td>
        <td style="padding: 6px; border: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: #dc2626;">-${Number(d.amount || 0)} ج.م</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>قسيمة راتب - ${escapeHtml(employee.name)}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 24px; color: #1e293b; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
          .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
          .grid { display: flex; gap: 16px; margin-bottom: 16px; }
          .col { flex: 1; }
          .highlight { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px; text-align: center; }
          .stamp { margin-top: 35px; display: flex; justify-content: space-between; padding: 0 40px; font-size: 13px; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="header">
          <h2 style="margin: 0;">مؤسسة الإدارة والمبيعات المتكاملة</h2>
          <h3 style="margin: 5px 0 0 0; color: #475569;">قسيمة راتب شهرية رسمية - (${escapeHtml(period?.month || '')})</h3>
        </div>

        <div class="box">
          <table style="border: none;">
            <tr>
              <td><strong>اسم الموظف:</strong> ${escapeHtml(employee.name)}</td>
              <td><strong>كود الموظف:</strong> ${escapeHtml(employee.code)}</td>
              <td><strong>المسمى الوظيفي:</strong> ${escapeHtml(employee.job_title || 'موظف')}</td>
            </tr>
            <tr>
              <td><strong>الرقم القومي:</strong> ${escapeHtml(employee.national_id)}</td>
              <td><strong>رقم الهاتف:</strong> ${escapeHtml(employee.phone || '—')}</td>
              <td><strong>رصيد الإجازات:</strong> ${leave_balance ? `${Number(leave_balance.remaining_days || 0)} متبقي من ${Number(leave_balance.allowed_days || 0)} يوم` : '—'}</td>
            </tr>
          </table>
        </div>

        <div class="grid">
          <div class="col highlight" style="border-top: 4px solid #3b82f6;">
            <div style="font-size: 11px; color: #64748b;">الراتب الأساسي</div>
            <div style="font-size: 16px; font-weight: bold; margin-top: 4px;">${summary.basic_salary} ج.م</div>
          </div>
          <div class="col highlight" style="border-top: 4px solid #10b981;">
            <div style="font-size: 11px; color: #64748b;">إجمالي العمولات</div>
            <div style="font-size: 16px; font-weight: bold; color: #10b981; margin-top: 4px;">+${summary.total_commissions} ج.م</div>
          </div>
          <div class="col highlight" style="border-top: 4px solid #ef4444;">
            <div style="font-size: 11px; color: #64748b;">السلف المخصومة</div>
            <div style="font-size: 16px; font-weight: bold; color: #ef4444; margin-top: 4px;">-${summary.total_advances || 0} ج.م</div>
          </div>
          <div class="col highlight" style="border-top: 4px solid #f97316;">
            <div style="font-size: 11px; color: #64748b;">الخصومات والجزاءات</div>
            <div style="font-size: 16px; font-weight: bold; color: #f97316; margin-top: 4px;">-${summary.total_deductions || 0} ج.م</div>
          </div>
          <div class="col highlight" style="border-top: 4px solid #6366f1; background: #eef2ff;">
            <div style="font-size: 11px; color: #4338ca; font-weight: bold;">صافي الراتب المستحق</div>
            <div style="font-size: 18px; font-weight: 900; color: #3730a3; margin-top: 4px;">${summary.total_payable} ج.م</div>
          </div>
        </div>

        ${commRows ? `
          <div style="margin-top: 14px;">
            <h4 style="margin: 0 0 6px 0; color: #0f172a;">تفاصيل العمولات المحققة:</h4>
            <table>
              <thead>
                <tr style="background: #f1f5f9;">
                  <th>#</th><th>المعاملة</th><th>العميل</th><th>المبلغ</th><th>النسبة</th><th>العمولة</th>
                </tr>
              </thead>
              <tbody>${commRows}</tbody>
            </table>
          </div>
        ` : ''}

        ${advRows ? `
          <div style="margin-top: 14px;">
            <h4 style="margin: 0 0 6px 0; color: #ef4444;">السلف النقدية المخصومة:</h4>
            <table>
              <thead>
                <tr style="background: #fef2f2;"><th>#</th><th>التاريخ</th><th>البيان</th><th>المبلغ</th></tr>
              </thead>
              <tbody>${advRows}</tbody>
            </table>
          </div>
        ` : ''}

        ${dedRows ? `
          <div style="margin-top: 14px;">
            <h4 style="margin: 0 0 6px 0; color: #f97316;">الخصومات والجزاءات:</h4>
            <table>
              <thead>
                <tr style="background: #fff7ed;"><th>#</th><th>التاريخ</th><th>السبب</th><th>المبلغ المخصوم</th></tr>
              </thead>
              <tbody>${dedRows}</tbody>
            </table>
          </div>
        ` : ''}

        <div class="stamp">
          <div>توقيع الموظف المستلم: .....................</div>
          <div>توقيع المدير المالي: .....................</div>
        </div>

        <script>
          window.onload = function() { window.print(); };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  // Filtered employees
  const filteredEmployees = useMemo(() => {
    return employees.filter(emp => {
      const q = (debouncedSearch || '').trim().toLowerCase();
      const matchSearch = !q ||
        emp.name?.toLowerCase().includes(q) ||
        emp.code?.toLowerCase().includes(q) ||
        emp.national_id?.includes(q) ||
        emp.phone?.includes(q) ||
        emp.job_title?.toLowerCase().includes(q);

      const matchSalary = salaryTypeFilter === 'all' || emp.salary_type === salaryTypeFilter;
      const matchStatus = statusFilter === 'all' || emp.status === statusFilter;

      return matchSearch && matchSalary && matchStatus;
    });
  }, [employees, debouncedSearch, salaryTypeFilter, statusFilter]);

  // KPIs
  const totalEmployeesCount = employees.length;
  const totalBasicSalaries = employees.reduce((s, e) => s + (Number(e.basic_salary) || 0), 0);
  const totalMonthCommissions = employees.reduce((s, e) => s + (Number(e.current_month_commissions) || 0), 0);
  const totalMonthAdvances = employees.reduce((s, e) => s + (Number(e.current_month_advances) || 0), 0);
  const totalMonthDeductions = employees.reduce((s, e) => s + (Number(e.current_month_deductions) || 0), 0);
  const totalPayrollPayable = employees.reduce((s, e) => s + (Number(e.total_monthly_payable) || 0), 0);

  return (
    <div className="space-y-6 animate-fade-in pb-16">
      
      {/* 1. Header Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-xs">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">إدارة الموظفين والرواتب والعمولات والسلف</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              بيانات الموظفين، السلف، الخصومات والجزاءات، رصيد الإجازات، والعمولات التلقائية المتعددة
            </p>
          </div>
        </div>

        <button
          onClick={handleOpenAdd}
          className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-bold transition-all shadow-md shadow-indigo-600/20 flex items-center gap-2 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>إضافة موظف جديد</span>
        </button>
      </div>

      {/* 2. KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-[11px] font-bold text-slate-400">إجمالي الموظفين</div>
          <div className="text-xl font-black text-slate-900 mt-1">{totalEmployeesCount} موظف</div>
          <div className="text-[10px] text-slate-400 mt-0.5">مسجلين بالنظام</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-[11px] font-bold text-slate-400">إجمالي الرواتب الأساسية</div>
          <div className="text-xl font-black text-blue-600 mt-1">{totalBasicSalaries.toLocaleString()} ج.م</div>
          <div className="text-[10px] text-slate-400 mt-0.5">شهرياً ثابت</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-[11px] font-bold text-slate-400">عمولات الشهر الحالي</div>
          <div className="text-xl font-black text-emerald-600 mt-1">+{totalMonthCommissions.toLocaleString()} ج.م</div>
          <div className="text-[10px] text-emerald-600 mt-0.5 font-bold">محسوبة آلياً من المبيعات</div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <div className="text-[11px] font-bold text-slate-400">السلف والخصومات للشهر</div>
          <div className="text-xl font-black text-rose-600 mt-1">-{(totalMonthAdvances + totalMonthDeductions).toLocaleString()} ج.م</div>
          <div className="text-[10px] text-rose-500 mt-0.5">سلف: {totalMonthAdvances} | خصم: {totalMonthDeductions}</div>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-indigo-900 to-slate-900 text-white p-4 rounded-2xl shadow-md">
          <div className="text-[11px] font-bold text-indigo-200">صافي المستحق للصرف</div>
          <div className="text-xl font-black text-amber-400 mt-1">{totalPayrollPayable.toLocaleString()} ج.م</div>
          <div className="text-[10px] text-indigo-200 mt-0.5">شامل العمولات ومخصوم السلف</div>
        </div>
      </div>

      {/* 3. Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="relative flex-1">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث بالاسم، كود الموظف، الرقم القومي، المسمى الوظيفي..."
            className="w-full pr-10 pl-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:border-indigo-500"
          />
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
        </div>

        <div className="flex items-center gap-2">
          <div className="min-w-[150px]">
            <SearchableSelect
              options={[
                { value: 'all', label: 'كل أنظمة الرواتب' },
                { value: 'fixed', label: 'راتب ثابت فقط' },
                { value: 'commission', label: 'عمولة فقط' },
                { value: 'fixed_and_commission', label: 'ثابت + عمولة' }
              ]}
              value={salaryTypeFilter}
              onChange={(val) => setSalaryTypeFilter(val || 'all')}
              placeholder="نظام الراتب"
              searchPlaceholder="ابحث في الأنظمة..."
              clearable={false}
            />
          </div>

          <div className="min-w-[130px]">
            <SearchableSelect
              options={[
                { value: 'all', label: 'كل الحالات' },
                { value: 'active', label: 'نشط فقط' },
                { value: 'inactive', label: 'معطل' }
              ]}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val || 'all')}
              placeholder="الحالة"
              searchPlaceholder="ابحث في الحالات..."
              clearable={false}
            />
          </div>
        </div>
      </div>

      {/* 4. Employees Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-20 text-center text-slate-400 text-xs font-bold">
            جاري تحميل بيانات الموظفين...
          </div>
        ) : filteredEmployees.length === 0 ? (
          <div className="py-20 text-center text-slate-400 text-xs font-bold">
            لا يوجد موظفين مطابقين للبحث
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50/80 text-slate-500 font-bold border-b border-slate-100">
                <tr>
                  <th className="py-3.5 px-4">الموظف والبيانات</th>
                  <th className="py-3.5 px-4">المسمى ورصيد الإجازات</th>
                  <th className="py-3.5 px-4 text-center">نظام الراتب</th>
                  <th className="py-3.5 px-4 text-center">الأساسي والعمولة</th>
                  <th className="py-3.5 px-4 text-center">سلف وخصومات الشهر</th>
                  <th className="py-3.5 px-4 text-center">صافي الراتب للشهر</th>
                  <th className="py-3.5 px-4 text-center">الإجراءات والعمليات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map(emp => {
                  const linkedCount = emp.linked_accounts?.length || 0;
                  const leaves = emp.leaves_summary || { allowed: 21, taken: 0, remaining: 21 };

                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                      {/* Name & Accounts */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 font-black flex items-center justify-center shrink-0 border border-indigo-100">
                            {emp.name.charAt(0)}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                              <span>{emp.name}</span>
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                                {emp.code}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono mt-0.5">
                              <span>بطاقة: {emp.national_id}</span>
                              {emp.national_id_image && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewIdImage(emp.national_id_image)}
                                  className="text-indigo-600 hover:underline flex items-center gap-0.5 font-bold cursor-pointer"
                                >
                                  <Camera className="w-3 h-3" />
                                  <span>معاينة البطاقة</span>
                                </button>
                              )}
                            </div>
                            {linkedCount > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleOpenLinkedAccounts(emp)}
                                className="flex items-center gap-1 mt-1 text-[10px] text-slate-600 hover:text-indigo-700 bg-slate-50 hover:bg-indigo-50/70 border border-slate-200/80 hover:border-indigo-200 px-2 py-0.5 rounded-lg transition-all cursor-pointer text-right max-w-full"
                                title="إدارة الحسابات المرتبطة بهذا الموظف"
                              >
                                <UserCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span className="font-bold shrink-0">الحسابات ({linkedCount}):</span>
                                <span className="font-mono font-bold text-indigo-600 truncate max-w-[160px]">
                                  {emp.linked_accounts.map(a => `@${a.username}`).join(', ')}
                                </span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenLinkedAccounts(emp)}
                                className="flex items-center gap-1 mt-1 text-[10px] text-slate-400 hover:text-indigo-600 hover:bg-indigo-50/50 px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold border border-dashed border-slate-200 hover:border-indigo-300"
                                title="ربط حساب مستخدم بهذا الموظف"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                <span>ربط حساب مستخدم</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Job title & Leaves */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-800">{emp.job_title || 'موظف'}</div>
                        <div className="flex items-center gap-1.5 mt-1">
                          <span className="text-[10px] px-2 py-0.5 rounded-md font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                            <Umbrella className="w-3 h-3 text-amber-600" />
                            <span>الإجازات: {leaves.remaining} من {leaves.allowed} يوم متبقي</span>
                          </span>
                        </div>
                      </td>

                      {/* Salary Type Badge */}
                      <td className="py-3.5 px-4 text-center">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold inline-block ${
                          emp.salary_type === 'fixed' 
                            ? 'bg-blue-50 text-blue-700 border border-blue-200' 
                            : emp.salary_type === 'commission'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-purple-50 text-purple-700 border border-purple-200'
                        }`}>
                          {emp.salary_type === 'fixed' ? 'راتب ثابت' : emp.salary_type === 'commission' ? 'عمولة فقط' : 'ثابت + عمولة'}
                        </span>
                        {emp.salary_type !== 'fixed' && (
                          <div className="text-[9px] text-slate-500 font-bold mt-0.5">
                            {emp.commission_target === 'item_commissions'
                              ? '🛍️ عمولة أصناف محددة'
                              : emp.commission_target === 'item_commissions_and_work_orders'
                              ? '🛍️ أصناف + أوامر شغل'
                              : emp.commission_target === 'department_sales'
                              ? `قسم: ${emp.target_department || 'محدد'}`
                              : (emp.commission_calculation_base === 'profit' ? '★ من الأرباح' : 'من المبيعات')}
                          </div>
                        )}
                      </td>

                      {/* Basic & Monthly Commission */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="font-mono font-bold text-slate-800">
                          {emp.salary_type !== 'commission' ? `${emp.basic_salary} ج.م` : '—'}
                        </div>
                        <div className="text-[10px] text-emerald-600 font-bold font-mono mt-0.5">
                          عمولة الشهر: +{emp.current_month_commissions || 0} ج.م
                        </div>
                      </td>

                      {/* Advances & Deductions */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="text-[11px] font-mono font-bold text-rose-600">
                          -{(Number(emp.current_month_advances || 0) + Number(emp.current_month_deductions || 0))} ج.م
                        </div>
                        <div className="text-[10px] text-slate-400">
                          سلف: {emp.current_month_advances || 0} | خصم: {emp.current_month_deductions || 0}
                        </div>
                      </td>

                      {/* Net Payable */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="font-mono font-black text-indigo-700 text-sm">
                          {(emp.total_monthly_payable || 0).toLocaleString()} ج.م
                        </div>
                        <span className="text-[9px] text-slate-400">صافي مستحق</span>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          
                          {/* Solafeh (Advance) */}
                          <button
                            onClick={() => handleOpenAdvances(emp)}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                            title="تسجيل وإدارة السلف"
                          >
                            <Coins className="w-3.5 h-3.5" />
                            <span>سلفة</span>
                          </button>

                          {/* Deduction (Khasm) */}
                          <button
                            onClick={() => handleOpenDeductions(emp)}
                            className="p-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-lg font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                            title="تسجيل خصم تأخير أو غياب أو جزاء"
                          >
                            <MinusCircle className="w-3.5 h-3.5" />
                            <span>خصم</span>
                          </button>

                          {/* Leaves (Egaza) */}
                          <button
                            onClick={() => handleOpenLeaves(emp)}
                            className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                            title="إدارة وتتبع رصيد الإجازات"
                          >
                            <Umbrella className="w-3.5 h-3.5" />
                            <span>إجازات</span>
                          </button>

                          {/* Statement / Salary Slip */}
                          <button
                            onClick={() => handleOpenStatement(emp)}
                            className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                            title="كشف حساب وراتب الموظف"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>الكشف</span>
                          </button>

                          {/* Manage Linked Accounts */}
                          <button
                            onClick={() => handleOpenLinkedAccounts(emp)}
                            className="p-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg font-bold text-[11px] transition-colors cursor-pointer flex items-center gap-1"
                            title="إدارة وربط حسابات المستخدمين بهذا الموظف"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>الحسابات</span>
                          </button>

                          {/* Edit */}
                          <button
                            onClick={() => handleOpenEdit(emp)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg transition-colors cursor-pointer"
                            title="تعديل بيانات الموظف ونظام الراتب"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          {/* Delete */}
                          <button
                            onClick={() => handleDeleteEmployee(emp)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                            title="تعطيل / حذف الموظف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* ========================================================================= */}
      {/* MODAL 1: ADD / EDIT EMPLOYEE                                              */}
      {/* ========================================================================= */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingEmployee ? `تعديل بيانات الموظف (${editingEmployee.name})` : 'إضافة موظف جديد ونظام الراتب'}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {saveSuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}
          {formError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Section 1: Basic Info */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
            <div className="text-xs font-black text-slate-800">1. البيانات الشخصية والرسمية للموظف:</div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">الاسم رباعي بالكامل *</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="مثال: محمود عبد السلام الشناوي"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">كود الموظف (اتركه فارغاً للتوليد الآلي)</label>
                <input
                  type="text"
                  value={formData.code}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                  placeholder="مثال: EMP-001"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">الرقم القومي (14 رقماً دقيقاً) *</label>
                <input
                  type="text"
                  required
                  maxLength={14}
                  value={formData.national_id}
                  onChange={(e) => setFormData({ ...formData, national_id: e.target.value.replace(/\D/g, '') })}
                  placeholder="29501011234567"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500 tracking-wider"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">رقم الهاتف للتواصل</label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="01012345678"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">المسمى الوظيفي</label>
                <input
                  type="text"
                  value={formData.job_title}
                  onChange={(e) => setFormData({ ...formData, job_title: e.target.value })}
                  placeholder="مثال: مسؤول مبيعات وفني صيانة"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">رصيد الإجازات السنوية المتاحة (بالأيام)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={formData.allowed_leave_days}
                  onChange={(e) => setFormData({ ...formData, allowed_leave_days: e.target.value })}
                  placeholder="21"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>

              {/* National ID Photo Attachment */}
              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center justify-between">
                  <span>صورة بطاقة الرقم القومي (وجه البطاقة أو الوجهين)</span>
                  {formData.national_id_image && (
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, national_id_image: '' })}
                      className="text-[10px] text-rose-500 hover:underline cursor-pointer"
                    >
                      إزالة الصورة المرفقة
                    </button>
                  )}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageFileChange}
                    className="block w-full text-xs text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer"
                  />
                  {formData.national_id_image && (
                    <img
                      src={formData.national_id_image}
                      alt="بطاقة الرقم القومي"
                      className="w-10 h-10 object-cover rounded-lg border border-slate-300 shrink-0 cursor-pointer"
                      onClick={() => setPreviewIdImage(formData.national_id_image)}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Salary & Commission System */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
            <div className="text-xs font-black text-slate-800">2. نظام المرتبات وحساب العمولات:</div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className={`p-3 rounded-xl border text-center cursor-pointer transition-all ${
                formData.salary_type === 'fixed' 
                  ? 'bg-indigo-50 border-indigo-400 text-indigo-900 font-bold shadow-xs' 
                  : 'bg-white border-slate-200 text-slate-600'
              }`}>
                <input
                  type="radio"
                  name="salary_type"
                  value="fixed"
                  checked={formData.salary_type === 'fixed'}
                  onChange={(e) => setFormData({ ...formData, salary_type: e.target.value })}
                  className="hidden"
                />
                <DollarSign className="w-5 h-5 mx-auto mb-1 text-blue-600" />
                <div className="text-xs font-bold">راتب ثابت فقط</div>
                <div className="text-[10px] text-slate-400 mt-0.5">مبلغ شهري بدون عمولات</div>
              </label>

              <label className={`p-3 rounded-xl border text-center cursor-pointer transition-all ${
                formData.salary_type === 'commission' 
                  ? 'bg-indigo-50 border-indigo-400 text-indigo-900 font-bold shadow-xs' 
                  : 'bg-white border-slate-200 text-slate-600'
              }`}>
                <input
                  type="radio"
                  name="salary_type"
                  value="commission"
                  checked={formData.salary_type === 'commission'}
                  onChange={(e) => setFormData({ ...formData, salary_type: e.target.value })}
                  className="hidden"
                />
                <Percent className="w-5 h-5 mx-auto mb-1 text-emerald-600" />
                <div className="text-xs font-bold">عمولة فقط</div>
                <div className="text-[10px] text-slate-400 mt-0.5">استحقاق من المبيعات/الشغل</div>
              </label>

              <label className={`p-3 rounded-xl border text-center cursor-pointer transition-all ${
                formData.salary_type === 'fixed_and_commission' 
                  ? 'bg-indigo-50 border-indigo-400 text-indigo-900 font-bold shadow-xs' 
                  : 'bg-white border-slate-200 text-slate-600'
              }`}>
                <input
                  type="radio"
                  name="salary_type"
                  value="fixed_and_commission"
                  checked={formData.salary_type === 'fixed_and_commission'}
                  onChange={(e) => setFormData({ ...formData, salary_type: e.target.value })}
                  className="hidden"
                />
                <Briefcase className="w-5 h-5 mx-auto mb-1 text-purple-600" />
                <div className="text-xs font-bold">ثابت + عمولة معاً</div>
                <div className="text-[10px] text-slate-400 mt-0.5">راتب شهري + إضافي بالعمولة</div>
              </label>
            </div>

            {/* Basic Salary input */}
            {formData.salary_type !== 'commission' && (
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">الراتب الأساسي الشهري (ج.م) *</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={formData.basic_salary}
                  onChange={(e) => setFormData({ ...formData, basic_salary: e.target.value })}
                  placeholder="مثال: 6000"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
                />
              </div>
            )}

            {/* Commission Settings */}
            {formData.salary_type !== 'fixed' && (
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">مصدر ونطاق استحقاق العمولة:</label>
                  <SearchableSelect
                    options={[
                      { value: 'item_commissions', label: '1. عمولة محددة لكل صنف / خدمة / سلة مباعة (حسب جدول المنتجات) ⭐' },
                      { value: 'all_sales', label: '2. كافة المبيعات (نسبة مئوية عامة على أي فاتورة بيع)' },
                      { value: 'department_sales', label: '3. قسم معين من المبيعات (نسبة على أصناف قسم محدد حصراً)' },
                      { value: 'work_orders', label: '4. أوامر الشغل وخدمات الصيانة فقط' },
                      { value: 'item_commissions_and_work_orders', label: '5. عمولة الأصناف المحددة + أوامر الشغل معاً ⭐' },
                      { value: 'both', label: '6. كافة المبيعات وأوامر الشغل معاً' },
                      { value: 'department_sales_and_work_orders', label: '7. قسم معين من المبيعات + أوامر الشغل معاً' }
                    ]}
                    value={formData.commission_target}
                    onChange={(val) => setFormData({ ...formData, commission_target: val || 'item_commissions' })}
                    placeholder="-- اختر نطاق العمولة --"
                    searchPlaceholder="ابحث في نطاقات العمولة..."
                    clearable={false}
                  />
                </div>

                {/* Info Callout for Item Commissions */}
                {(formData.commission_target === 'item_commissions' || formData.commission_target === 'item_commissions_and_work_orders') && (
                  <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 text-emerald-950 text-xs space-y-1">
                    <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                      <Sparkles className="w-4 h-4 text-emerald-600" />
                      <span>نظام العمولة المباشرة لكل صنف / خدمة / سلة:</span>
                    </div>
                    <p className="text-[11px] text-emerald-700 leading-relaxed">
                      يتم احتساب أرباح وعمولة هذا الموظف آلياً وفقاً للنسبة المئوية (%) أو المبلغ الثابت (ج.م) المحدد في بطاقة كل صنف أو خدمة صيانة أو سلة في شاشة جدول المنتجات عند كل عملية بيع أو إنجاز أمر شغل.
                    </p>
                  </div>
                )}

                {/* Target Department Selection */}
                {(formData.commission_target === 'department_sales' || formData.commission_target === 'department_sales_and_work_orders') && (
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">حدد القسم أو التصنيف المستهدف للعمولة:</label>
                    <SearchableSelect
                      options={categories.map(c => ({
                        value: c.name,
                        label: c.name,
                        sublabel: c.parent_name ? `تابع لـ: ${c.parent_name}` : ''
                      }))}
                      value={formData.target_department}
                      onChange={(val) => setFormData({ ...formData, target_department: val || '' })}
                      placeholder="-- اختر القسم أو الفئة المستهدفة --"
                      searchPlaceholder="ابحث في الأقسام والفئات..."
                      clearable={false}
                    />
                  </div>
                )}

                {/* Commission Calculation Base: Total Sales vs Total Profit */}
                {formData.commission_target !== 'work_orders' && formData.commission_target !== 'item_commissions' && formData.commission_target !== 'item_commissions_and_work_orders' && (
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      أساس احتساب عمولة المبيعات:
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        (formData.commission_calculation_base || 'sales') === 'sales'
                          ? 'bg-blue-50/80 border-blue-400 text-blue-900 font-black shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 font-bold hover:bg-slate-50'
                      }`}>
                        <input
                          type="radio"
                          name="commission_calculation_base"
                          value="sales"
                          checked={(formData.commission_calculation_base || 'sales') === 'sales'}
                          onChange={() => setFormData({ ...formData, commission_calculation_base: 'sales' })}
                          className="text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span className="text-xs">من إجمالي المبيعات (Revenue)</span>
                      </label>

                      <label className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        formData.commission_calculation_base === 'profit'
                          ? 'bg-emerald-50/80 border-emerald-400 text-emerald-900 font-black shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 font-bold hover:bg-slate-50'
                      }`}>
                        <input
                          type="radio"
                          name="commission_calculation_base"
                          value="profit"
                          checked={formData.commission_calculation_base === 'profit'}
                          onChange={() => setFormData({ ...formData, commission_calculation_base: 'profit' })}
                          className="text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <span className="text-xs">من إجمالي الأرباح (Net Profit)</span>
                      </label>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1">
                      {(formData.commission_calculation_base || 'sales') === 'sales'
                        ? '💡 تُحسب النسبة من إجمالي قيمة مبيعات البضائع في الفاتورة.'
                        : '💡 تُحسب النسبة من صافي ربح البضائع (سعر البيع - سعر التكلفة/الشراء) لكل صنف في الفاتورة.'}
                    </p>
                  </div>
                )}

                {/* Sales Commission Percentage */}
                {formData.commission_target !== 'work_orders' && formData.commission_target !== 'item_commissions' && formData.commission_target !== 'item_commissions_and_work_orders' && (
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      نسبة العمولة من المبيعات (%)
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={formData.sales_commission_percentage}
                        onChange={(e) => setFormData({ ...formData, sales_commission_percentage: e.target.value })}
                        placeholder="مثال: 5"
                        className="w-full pl-8 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
                      />
                      <Percent className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    </div>
                  </div>
                )}

                {/* Work Order Commission Settings */}
                {(formData.commission_target === 'work_orders' || formData.commission_target === 'both' || formData.commission_target === 'department_sales_and_work_orders' || formData.commission_target === 'item_commissions_and_work_orders') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-indigo-50/50 rounded-xl border border-indigo-100">
                    <div>
                      <label className="text-xs font-bold text-indigo-900 block mb-1">طريقة عمولة أمر الشغل</label>
                      <select
                        value={formData.work_order_commission_type}
                        onChange={(e) => setFormData({ ...formData, work_order_commission_type: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none"
                      >
                        <option value="percentage">نسبة مئوية (%) من قيمة خدمة الصيانة</option>
                        <option value="fixed_amount">مبلغ مقطوع ثابت (ج.م) لكل أمر شغل</option>
                        <option value="item_commissions">بحسب عمولة الأصناف وخدمات الصيانة المحددة في جدول المنتجات</option>
                      </select>
                    </div>

                    {formData.work_order_commission_type !== 'item_commissions' ? (
                      <div>
                        <label className="text-xs font-bold text-indigo-900 block mb-1">
                          قيمة عمولة أمر الشغل ({formData.work_order_commission_type === 'percentage' ? '%' : 'ج.م'})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={formData.work_order_commission_value}
                          onChange={(e) => setFormData({ ...formData, work_order_commission_value: e.target.value })}
                          placeholder={formData.work_order_commission_type === 'percentage' ? 'مثال: 10%' : 'مثال: 50 ج.م'}
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center text-[11px] text-indigo-700 font-bold bg-white/70 p-2 rounded-xl border border-indigo-200">
                        <span>✓ يتم تطبيق العمولة المحددة لكل خدمة في جدول المنتجات</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            {/* Left: Previous Employee Button */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviousEmployee}
                disabled={isPreviousDisabled}
                className={`px-3.5 py-2 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-all text-xs cursor-pointer ${
                  isPreviousDisabled
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 shadow-xs active:scale-95'
                }`}
                title={editingEmployee ? 'الانتقال للموظف السابق في القائمة' : 'استعراض آخر موظف تمت إضافته'}
              >
                <span>⬅️ السابق</span>
                {previousEmployeeTarget && (
                  <span className="hidden md:inline font-mono text-[10px] bg-amber-200/70 text-amber-900 px-1.5 py-0.5 rounded">
                    ({previousEmployeeTarget.name})
                  </span>
                )}
              </button>

              {editingEmployee && (
                <button
                  type="button"
                  onClick={handleSwitchToNew}
                  className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                  title="الخروج من الموظف السابق وبدء إضافة موظف جديد"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>جديد ✨</span>
                </button>
              )}
            </div>

            {/* Right: Next & Save & Close */}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => { setIsModalOpen(false); setEditingEmployee(null); setSaveSuccessMsg(''); }}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-xs cursor-pointer"
              >
                إغلاق
              </button>

              <button
                type="button"
                onClick={handleSaveAndClose}
                disabled={submitting}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-xs shadow-xs cursor-pointer"
                title="حفظ الموظف الحالي وإغلاق النافذة"
              >
                💾 حفظ وإنهاء
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl font-bold text-xs shadow-md flex items-center gap-1.5 cursor-pointer transition-all"
                title={editingEmployee ? 'حفظ التعديلات والانتقال للتالي' : 'حفظ الموظف الحالي وتفريغ النموذج لإضافة الموظف التالي مباشرة'}
              >
                <span>{submitting ? 'جاري الحفظ...' : (editingEmployee ? 'التالي (تحديث ومتابعة) ➡️' : 'التالي (حفظ وإضافة التالي) ➡️')}</span>
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 2: ADVANCES (السلف النقدية)                                         */}
      {/* ========================================================================= */}
      <Modal
        isOpen={advancesModalOpen}
        onClose={() => setAdvancesModalOpen(false)}
        title={selectedEmpForAdvances ? `إدارة السلف النقدية للموظف (${selectedEmpForAdvances.name})` : 'السلف'}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {/* New Advance Form */}
          <form onSubmit={handleCreateAdvanceSubmit} className="p-4 bg-rose-50/60 rounded-2xl border border-rose-100 space-y-3">
            <div className="text-xs font-black text-rose-900 flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-rose-600" />
              <span>تسجيل سلفة نقدية جديدة (تُخصم آلياً من الراتب الشهري):</span>
            </div>

            {advanceError && (
              <div className="p-2.5 bg-rose-100 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{advanceError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">مبلغ السلفة (ج.م) *</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={advanceForm.amount}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, amount: e.target.value })}
                  placeholder="500"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">تاريخ السلفة</label>
                <input
                  type="date"
                  required
                  value={advanceForm.advance_date}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, advance_date: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">السبب / البيان</label>
                <input
                  type="text"
                  value={advanceForm.reason}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, reason: e.target.value })}
                  placeholder="سلفة طارئة..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-rose-500"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submittingAdvance}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5" />
                <span>{submittingAdvance ? 'جاري التسجيل...' : 'تسجيل وخصم السلفة'}</span>
              </button>
            </div>
          </form>

          {/* Advances History Table */}
          <div className="space-y-2">
            <div className="text-xs font-black text-slate-800">سجل السلف المسجلة:</div>
            {loadingAdvances ? (
              <div className="py-8 text-center text-slate-400 text-xs">جاري التحميل...</div>
            ) : advancesList.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-slate-200">
                لا توجد سلف مسجلة لهذا الموظف
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto rounded-2xl border border-slate-200">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-2.5">التاريخ</th>
                      <th className="p-2.5">المبلغ</th>
                      <th className="p-2.5">السبب</th>
                      <th className="p-2.5 text-center">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {advancesList.map(adv => (
                      <tr key={adv.id} className="hover:bg-slate-50/50">
                        <td className="p-2.5 font-mono text-slate-600">{adv.advance_date}</td>
                        <td className="p-2.5 font-mono font-bold text-rose-600">-{adv.amount} ج.م</td>
                        <td className="p-2.5 text-slate-700">{adv.reason || '—'}</td>
                        <td className="p-2.5 text-center">
                          <button
                            onClick={() => handleDeleteAdvance(adv.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                            title="حذف السلفة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 3: DEDUCTIONS & PENALTIES (الخصومات والجزاءات)                      */}
      {/* ========================================================================= */}
      <Modal
        isOpen={deductionsModalOpen}
        onClose={() => setDeductionsModalOpen(false)}
        title={selectedEmpForDeductions ? `الخصومات والجزاءات للموظف (${selectedEmpForDeductions.name})` : 'الخصومات'}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <form onSubmit={handleCreateDeductionSubmit} className="p-4 bg-amber-50/60 rounded-2xl border border-amber-100 space-y-3">
            <div className="text-xs font-black text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>تسجيل خصم تأخير أو غياب أو جزاء إداري:</span>
            </div>

            {deductionError && (
              <div className="p-2.5 bg-rose-100 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{deductionError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">نوع الخصم</label>
                <SearchableSelect
                  options={[
                    { value: 'delay', label: 'تأخير في الحضور' },
                    { value: 'absence', label: 'غياب بدون إذن' },
                    { value: 'penalty', label: 'جزاء إداري / مخالفة' },
                    { value: 'damage', label: 'تلفيات / إهمال عهدة' },
                    { value: 'other', label: 'خصم مالي آخر' }
                  ]}
                  value={deductionForm.deduction_type}
                  onChange={(val) => setDeductionForm({ ...deductionForm, deduction_type: val || 'delay' })}
                  placeholder="-- اختر نوع الخصم --"
                  searchPlaceholder="ابحث في أنواع الخصومات..."
                  clearable={false}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">تاريخ الخصم</label>
                <input
                  type="date"
                  required
                  value={deductionForm.deduction_date}
                  onChange={(e) => setDeductionForm({ ...deductionForm, deduction_date: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1 flex items-center justify-between">
                  <span>عدد الأيام المخصومة (اختياري)</span>
                  <span className="text-[10px] text-slate-400">مثال: 1 أو 0.5</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={deductionForm.days_deducted}
                  onChange={(e) => handleDaysDeductedChange(e.target.value)}
                  placeholder="مثال: 1"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">مبلغ الخصم الفعلي (ج.م) *</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={deductionForm.amount}
                  onChange={(e) => setDeductionForm({ ...deductionForm, amount: e.target.value })}
                  placeholder="المبلغ المخصوم..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-rose-700 outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-slate-700 block mb-1">سبب الخصم والبيان *</label>
                <input
                  type="text"
                  required
                  value={deductionForm.reason}
                  onChange={(e) => setDeductionForm({ ...deductionForm, reason: e.target.value })}
                  placeholder="مثال: تأخير لمدة ساعتين في موعد الحضور صباحاً"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submittingDeduction}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <MinusCircle className="w-3.5 h-3.5" />
                <span>{submittingDeduction ? 'جاري التسجيل...' : 'تسجيل الخصم بالراتب'}</span>
              </button>
            </div>
          </form>

          {/* Deductions History Table */}
          <div className="space-y-2">
            <div className="text-xs font-black text-slate-800">سجل الخصومات والجزاءات:</div>
            {loadingDeductions ? (
              <div className="py-8 text-center text-slate-400 text-xs">جاري التحميل...</div>
            ) : deductionsList.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-slate-200">
                لا توجد خصومات أو جزاءات مسجلة
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto rounded-2xl border border-slate-200">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-2.5">التاريخ</th>
                      <th className="p-2.5">النوع</th>
                      <th className="p-2.5">السبب</th>
                      <th className="p-2.5">المبلغ</th>
                      <th className="p-2.5 text-center">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {deductionsList.map(ded => (
                      <tr key={ded.id} className="hover:bg-slate-50/50">
                        <td className="p-2.5 font-mono text-slate-600">{ded.deduction_date}</td>
                        <td className="p-2.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700">
                            {ded.deduction_type === 'delay' ? 'تأخير' : ded.deduction_type === 'absence' ? 'غياب' : 'جزاء'}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-700">
                          {ded.reason} {ded.days_deducted > 0 ? `(${ded.days_deducted} يوم)` : ''}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-rose-600">-{ded.amount} ج.م</td>
                        <td className="p-2.5 text-center">
                          <button
                            onClick={() => handleDeleteDeduction(ded.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                            title="حذف الخصم"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 4: LEAVES & VACATIONS (الإجازات وتتبع الرصيد)                       */}
      {/* ========================================================================= */}
      <Modal
        isOpen={leavesModalOpen}
        onClose={() => setLeavesModalOpen(false)}
        title={selectedEmpForLeaves ? `إدارة وتتبع رصيد إجازات الموظف (${selectedEmpForLeaves.name})` : 'الإجازات'}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {/* Leaves Balance Widget */}
          <div className="grid grid-cols-3 gap-3 p-4 bg-blue-50/60 rounded-2xl border border-blue-100 text-center">
            <div>
              <div className="text-[11px] font-bold text-slate-500">الرصيد الكلي السنوي</div>
              <div className="text-lg font-black text-slate-800 mt-0.5">{leavesSummary.allowed_days} يوم</div>
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-500">الأيام المستهلكة</div>
              <div className="text-lg font-black text-rose-600 mt-0.5">{leavesSummary.used_days} يوم</div>
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-500">الرصيد المتبقي</div>
              <div className="text-lg font-black text-emerald-600 mt-0.5">{leavesSummary.remaining_days} يوم</div>
            </div>
          </div>

          {/* New Leave Form */}
          <form onSubmit={handleCreateLeaveSubmit} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
            <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <Umbrella className="w-4 h-4 text-blue-600" />
              <span>تسجيل إجازة جديدة للموظف:</span>
            </div>

            {leaveError && (
              <div className="p-2.5 bg-rose-100 text-rose-800 rounded-xl text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{leaveError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">نوع الإجازة</label>
                <SearchableSelect
                  options={[
                    { value: 'annual', label: 'إجازة سنوية / اعتيادية' },
                    { value: 'emergency', label: 'إجازة عارضة' },
                    { value: 'sick', label: 'إجازة مرضية' },
                    { value: 'unpaid', label: 'إجازة بدون راتب' }
                  ]}
                  value={leaveForm.leave_type}
                  onChange={(val) => setLeaveForm({ ...leaveForm, leave_type: val || 'annual' })}
                  placeholder="-- اختر نوع الإجازة --"
                  searchPlaceholder="ابحث في أنواع الإجازات..."
                  clearable={false}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">عدد الأيام *</label>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  required
                  value={leaveForm.days_count}
                  onChange={(e) => setLeaveForm({ ...leaveForm, days_count: e.target.value })}
                  placeholder="1"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">تاريخ البداية</label>
                <input
                  type="date"
                  required
                  value={leaveForm.start_date}
                  onChange={(e) => setLeaveForm({ ...leaveForm, start_date: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">تاريخ النهاية</label>
                <input
                  type="date"
                  required
                  value={leaveForm.end_date}
                  onChange={(e) => setLeaveForm({ ...leaveForm, end_date: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold text-slate-700 block mb-1">سبب الإجازة / الملاحظات</label>
                <input
                  type="text"
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                  placeholder="ظرف خاص..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={submittingLeave}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Umbrella className="w-3.5 h-3.5" />
                <span>{submittingLeave ? 'جاري التسجيل...' : 'تسجيل الإجازة'}</span>
              </button>
            </div>
          </form>

          {/* Leaves History Table */}
          <div className="space-y-2">
            <div className="text-xs font-black text-slate-800">سجل الإجازات المسجلة للعام الحالي:</div>
            {loadingLeaves ? (
              <div className="py-8 text-center text-slate-400 text-xs">جاري التحميل...</div>
            ) : leavesList.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs bg-slate-50 rounded-2xl border border-slate-200">
                لا توجد إجازات مسجلة لهذا الموظف
              </div>
            ) : (
              <div className="max-h-60 overflow-y-auto rounded-2xl border border-slate-200">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-2.5">الفترة</th>
                      <th className="p-2.5">الأيام</th>
                      <th className="p-2.5">النوع</th>
                      <th className="p-2.5">السبب</th>
                      <th className="p-2.5 text-center">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leavesList.map(l => (
                      <tr key={l.id} className="hover:bg-slate-50/50">
                        <td className="p-2.5 font-mono text-slate-600">
                          {l.start_date} إلى {l.end_date}
                        </td>
                        <td className="p-2.5 font-bold font-mono text-slate-800">{l.days_count} يوم</td>
                        <td className="p-2.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700">
                            {l.leave_type === 'annual' ? 'سنوية' : l.leave_type === 'emergency' ? 'عارضة' : l.leave_type === 'sick' ? 'مرضية' : 'بدون راتب'}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-700">{l.reason || '—'}</td>
                        <td className="p-2.5 text-center">
                          <button
                            onClick={() => handleDeleteLeave(l.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                            title="إلغاء الإجازة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 5: STATEMENT & PAYROLL (كشف حساب الراتب الشامل)                      */}
      {/* ========================================================================= */}
      <Modal
        isOpen={statementModalOpen}
        onClose={() => setStatementModalOpen(false)}
        title={selectedEmpForStatement ? `كشف حساب وراتب الموظف: ${selectedEmpForStatement.name}` : 'كشف الراتب'}
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          {/* Header & Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div className="flex items-center gap-3">
              <label className="text-xs font-bold text-slate-700">اختر شهر الراتب:</label>
              <input
                type="month"
                value={statementMonth}
                onChange={handleMonthChange}
                className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold font-mono text-slate-800 outline-none focus:border-indigo-500"
              />
            </div>

            <button
              onClick={handlePrintSalarySlip}
              disabled={loadingStatement || !statementData}
              className="px-4 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer shadow-xs"
            >
              <Printer className="w-4 h-4 text-amber-400" />
              <span>طباعة قسيمة الراتب الرسمية</span>
            </button>
          </div>

          {loadingStatement ? (
            <div className="py-16 text-center text-slate-400 text-xs font-bold">
              جاري حساب تفاصيل الراتب والعمولات والسلف...
            </div>
          ) : !statementData ? (
            <div className="py-16 text-center text-slate-400 text-xs">لا تتوفر بيانات</div>
          ) : (
            <div className="space-y-4">
              {/* Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-500">الراتب الأساسي</div>
                  <div className="text-sm font-black text-slate-800 font-mono mt-0.5">
                    {statementData.summary.basic_salary} ج.م
                  </div>
                </div>

                <div className="bg-emerald-50/70 p-3 rounded-2xl border border-emerald-200">
                  <div className="text-[10px] font-bold text-emerald-800">إجمالي العمولات</div>
                  <div className="text-sm font-black text-emerald-700 font-mono mt-0.5">
                    +{statementData.summary.total_commissions} ج.م
                  </div>
                </div>

                <div className="bg-rose-50/70 p-3 rounded-2xl border border-rose-200">
                  <div className="text-[10px] font-bold text-rose-800">السلف المخصومة</div>
                  <div className="text-sm font-black text-rose-700 font-mono mt-0.5">
                    -{statementData.summary.total_advances || 0} ج.م
                  </div>
                </div>

                <div className="bg-amber-50/70 p-3 rounded-2xl border border-amber-200">
                  <div className="text-[10px] font-bold text-amber-800">الخصومات والجزاءات</div>
                  <div className="text-sm font-black text-amber-700 font-mono mt-0.5">
                    -{statementData.summary.total_deductions || 0} ج.م
                  </div>
                </div>

                <div className="col-span-2 sm:col-span-1 bg-indigo-900 text-white p-3 rounded-2xl shadow-sm">
                  <div className="text-[10px] font-bold text-indigo-200">صافي المستحق</div>
                  <div className="text-base font-black text-amber-400 font-mono mt-0.5">
                    {statementData.summary.total_payable} ج.م
                  </div>
                </div>
              </div>

              {/* Sub-tabs */}
              <div className="flex border-b border-slate-200 gap-2 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setStatementTab('all')}
                  className={`pb-2 px-2 border-b-2 transition-all cursor-pointer ${
                    statementTab === 'all' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-400'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setStatementTab('commissions')}
                  className={`pb-2 px-2 border-b-2 transition-all cursor-pointer ${
                    statementTab === 'commissions' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-400'
                  }`}
                >
                  العمولات ({statementData.commissions?.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setStatementTab('advances')}
                  className={`pb-2 px-2 border-b-2 transition-all cursor-pointer ${
                    statementTab === 'advances' ? 'border-rose-600 text-rose-600' : 'border-transparent text-slate-400'
                  }`}
                >
                  السلف ({statementData.advances?.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setStatementTab('deductions')}
                  className={`pb-2 px-2 border-b-2 transition-all cursor-pointer ${
                    statementTab === 'deductions' ? 'border-amber-600 text-amber-600' : 'border-transparent text-slate-400'
                  }`}
                >
                  الخصومات والجزاءات ({statementData.deductions?.length || 0})
                </button>
              </div>

              {/* Tables depending on tab */}
              <div className="max-h-80 overflow-y-auto space-y-4">
                {(statementTab === 'all' || statementTab === 'commissions') && (
                  <div>
                    <div className="text-xs font-black text-slate-800 mb-1 flex items-center justify-between">
                      <span>حركات العمولات المحسوبة:</span>
                      <span className="text-emerald-600 font-mono">+{statementData.summary.total_commissions} ج.م</span>
                    </div>
                    {(!statementData.commissions || statementData.commissions.length === 0) ? (
                      <div className="py-4 text-center text-slate-400 text-xs bg-slate-50 rounded-xl">لا توجد عمولات</div>
                    ) : (
                      <table className="w-full text-right text-xs border border-slate-200 rounded-xl overflow-hidden">
                        <thead className="bg-slate-50 font-bold text-slate-600">
                          <tr>
                            <th className="p-2">التاريخ</th>
                            <th className="p-2">المعاملة</th>
                            <th className="p-2">الحساب</th>
                            <th className="p-2">العميل</th>
                            <th className="p-2 text-center">القيمة</th>
                            <th className="p-2 text-center">النسبة</th>
                            <th className="p-2 text-center">العمولة</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {statementData.commissions.map(c => (
                            <tr key={c.id}>
                              <td className="p-2 font-mono text-slate-400">{c.created_at?.slice(0, 10)}</td>
                              <td className="p-2 font-bold">{c.transaction_type === 'sale' ? 'مبيعات' : 'أمر شغل'} ({c.reference_number || c.reference_id})</td>
                              <td className="p-2 font-mono text-indigo-600">@{c.user_username || 'حساب'}</td>
                              <td className="p-2">{c.customer_name || 'نقدي'}</td>
                              <td className="p-2 text-center font-mono">{c.transaction_amount} ج.م</td>
                              <td className="p-2 text-center font-mono text-[11px] font-bold">
                                {c.commission_rate > 0 ? `${c.commission_rate}%` : 'أصناف محددة'}
                              </td>
                              <td className="p-2 text-center font-mono font-bold text-emerald-600">+{c.commission_amount} ج.م</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {(statementTab === 'all' || statementTab === 'advances') && (
                  <div>
                    <div className="text-xs font-black text-rose-800 mb-1 flex items-center justify-between">
                      <span>السلف النقدية المخصومة:</span>
                      <span className="text-rose-600 font-mono">-{statementData.summary.total_advances || 0} ج.م</span>
                    </div>
                    {(!statementData.advances || statementData.advances.length === 0) ? (
                      <div className="py-4 text-center text-slate-400 text-xs bg-slate-50 rounded-xl">لا توجد سلف مخصومة لهذا الشهر</div>
                    ) : (
                      <table className="w-full text-right text-xs border border-rose-100 rounded-xl overflow-hidden">
                        <thead className="bg-rose-50 font-bold text-rose-900">
                          <tr>
                            <th className="p-2">تاريخ السلفة</th>
                            <th className="p-2">البيان</th>
                            <th className="p-2 text-center">المبلغ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-rose-50">
                          {statementData.advances.map(a => (
                            <tr key={a.id}>
                              <td className="p-2 font-mono text-slate-600">{a.advance_date}</td>
                              <td className="p-2">{a.reason || 'سلفة نقدية'}</td>
                              <td className="p-2 text-center font-mono font-bold text-rose-600">-{a.amount} ج.م</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {(statementTab === 'all' || statementTab === 'deductions') && (
                  <div>
                    <div className="text-xs font-black text-amber-800 mb-1 flex items-center justify-between">
                      <span>الخصومات والجزاءات:</span>
                      <span className="text-amber-600 font-mono">-{statementData.summary.total_deductions || 0} ج.م</span>
                    </div>
                    {(!statementData.deductions || statementData.deductions.length === 0) ? (
                      <div className="py-4 text-center text-slate-400 text-xs bg-slate-50 rounded-xl">لا توجد خصومات مسجلة لهذا الشهر</div>
                    ) : (
                      <table className="w-full text-right text-xs border border-amber-100 rounded-xl overflow-hidden">
                        <thead className="bg-amber-50 font-bold text-amber-900">
                          <tr>
                            <th className="p-2">التاريخ</th>
                            <th className="p-2">النوع</th>
                            <th className="p-2">السبب</th>
                            <th className="p-2 text-center">المبلغ المخصوم</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-50">
                          {statementData.deductions.map(d => (
                            <tr key={d.id}>
                              <td className="p-2 font-mono text-slate-600">{d.deduction_date}</td>
                              <td className="p-2">
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                  {d.deduction_type === 'delay' ? 'تأخير' : d.deduction_type === 'absence' ? 'غياب' : 'جزاء'}
                                </span>
                              </td>
                              <td className="p-2">{d.reason} {d.days_deducted > 0 ? `(${d.days_deducted} يوم)` : ''}</td>
                              <td className="p-2 text-center font-mono font-bold text-rose-600">-{d.amount} ج.م</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 6: NATIONAL ID IMAGE PREVIEW                                        */}
      {/* ========================================================================= */}
      <Modal
        isOpen={!!previewIdImage}
        onClose={() => setPreviewIdImage(null)}
        title="معاينة بطاقة الرقم القومي"
        maxWidth="max-w-xl"
      >
        <div className="p-2 text-center">
          {previewIdImage && (
            <img
              src={previewIdImage}
              alt="صورة البطاقة"
              className="max-h-[70vh] w-auto mx-auto rounded-2xl border border-slate-300 shadow-md"
            />
          )}
          <div className="mt-4 flex justify-end">
            <button
              onClick={() => setPreviewIdImage(null)}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl"
            >
              إغلاق
            </button>
          </div>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 7: MANAGE LINKED USER ACCOUNTS                                      */}
      {/* ========================================================================= */}
      <Modal
        isOpen={linkedAccountsModalOpen}
        onClose={() => setLinkedAccountsModalOpen(false)}
        title={selectedEmpForAccounts ? `إدارة الحسابات المرتبطة بالموظف (${selectedEmpForAccounts.name})` : 'إدارة الحسابات المرتبطة'}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {/* Informative Guidance Banner */}
          <div className="p-3.5 bg-indigo-50 border border-indigo-200/80 rounded-2xl flex items-start gap-2.5 text-xs text-indigo-900 leading-relaxed">
            <Sparkles className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block text-indigo-950 mb-0.5">تزامن الحضور والانصراف والقفل التلقائي:</span>
              <span>
                يمكن للموظف امتلاك أكثر من حساب مستخدم (مثل حساب كاشير وحساب مندوب). عند تسجيل الحضور الصباحي بأي حساب، 
                يتم اعتماده لكافة حساباته ولا يُطلب منه تسجيل الحضور مجدداً. وعند تسجيل الانصراف، يتم قفل ومنع الدخول بكافة الحسابات المربوطة لنهاية اليوم.
              </span>
            </div>
          </div>

          {/* Feedback Alerts */}
          {linkedAccountsError && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{linkedAccountsError}</span>
            </div>
          )}

          {linkedAccountsSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{linkedAccountsSuccess}</span>
            </div>
          )}

          {/* Currently Linked Accounts */}
          <div>
            <div className="text-xs font-bold text-slate-800 mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-indigo-600" />
                <span>الحسابات المرتبطة حالياً بهذا الموظف ({selectedEmpForAccounts?.linked_accounts?.length || 0})</span>
              </span>
              <span className="font-mono text-[11px] text-slate-400 font-normal">
                كود الموظف: {selectedEmpForAccounts?.code}
              </span>
            </div>

            {(!selectedEmpForAccounts?.linked_accounts || selectedEmpForAccounts.linked_accounts.length === 0) ? (
              <div className="p-6 bg-slate-50 border border-slate-200/80 rounded-2xl text-center text-slate-400 text-xs font-bold">
                لا توجد أي حسابات مستخدمين مرتبطة بهذا الموظف حالياً. اختر حساباً من الأسفل لربطه.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs">
                {selectedEmpForAccounts.linked_accounts.map(acc => (
                  <div key={acc.id} className="p-3 flex items-center justify-between hover:bg-slate-50/60 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 font-black flex items-center justify-center text-xs">
                        {acc.name ? acc.name.charAt(0) : 'U'}
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 text-xs flex items-center gap-2">
                          <span>{acc.name}</span>
                          <span className="font-mono text-[11px] text-indigo-600 font-bold bg-indigo-50 px-1.5 py-0.5 rounded">
                            @{acc.username}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5 font-bold">
                          <span>{acc.job_title || 'موظف'}</span>
                          <span>•</span>
                          <span className="text-slate-600">{acc.role === 'admin' ? 'مدير عام' : acc.role === 'cashier' ? 'كاشير' : acc.role === 'rep' ? 'مندوب' : 'مخصص'}</span>
                          <span>•</span>
                          <span className={acc.status === 'active' ? 'text-emerald-600' : 'text-rose-600'}>
                            {acc.status === 'active' ? 'نشط' : 'معطل'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={unlinkingUserId === acc.id}
                      onClick={() => handleUnlinkAccount(acc.id)}
                      className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 border border-rose-200/60"
                      title="إلغاء ارتباط هذا الحساب بالموظف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{unlinkingUserId === acc.id ? 'جاري الفك...' : 'إلغاء الربط'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Link New Account Section */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <label className="text-xs font-bold text-slate-800 block mb-1.5 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-indigo-600" />
              <span>ربط حساب مستخدم إضافي بهذا الموظف:</span>
            </label>

            {loadingAllUsers ? (
              <div className="text-xs text-slate-400 font-bold py-2">جاري تحميل قائمة المستخدمين...</div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={selectedUserToLink}
                  onChange={(e) => setSelectedUserToLink(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="">-- اختر حساب المستخدم للربط --</option>
                  {allUsersList
                    .filter(u => !selectedEmpForAccounts?.linked_accounts?.some(la => la.id === u.id))
                    .map(u => {
                      const isLinkedToOther = u.employee_id && u.employee_id !== selectedEmpForAccounts?.id;
                      return (
                        <option key={u.id} value={u.id}>
                          {u.name} (@{u.username}) — {u.job_title || u.role} {isLinkedToOther ? `(مرتبط حالياً بالموظف: ${u.employee_name || u.employee_code})` : '(غير مربوط)'}
                        </option>
                      );
                    })}
                </select>

                <button
                  type="button"
                  disabled={!selectedUserToLink || linkingAccount}
                  onClick={handleLinkAccount}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>{linkingAccount ? 'جاري الربط...' : 'ربط هذا الحساب'}</span>
                </button>
              </div>
            )}
            <p className="text-[10px] text-slate-400 mt-2 font-medium">
              * يمكنك أيضاً ربط الحسابات مباشرة من شاشة "إدارة الحسابات والصلاحيات" عبر اختيار الموظف صاحب الحساب.
            </p>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setLinkedAccountsModalOpen(false)}
              className="px-5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
            >
              إغلاق
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
}
