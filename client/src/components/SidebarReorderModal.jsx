import React, { useState, useEffect, useRef } from 'react';
import { 
  ArrowUp, ArrowDown, ChevronsUp, ChevronsDown, GripVertical, 
  RotateCcw, Check, X, Search, Sparkles, SlidersHorizontal, ArrowUpDown
} from 'lucide-react';
import Modal from './Modal';

export default function SidebarReorderModal({
  isOpen,
  onClose,
  tabs = [],
  defaultTabs = [],
  onSave,
  onReset
}) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [draggedId, setDraggedId] = useState(null);
  const [saving, setSaving] = useState(false);
  const lastHoveredRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setItems([...tabs]);
      setSearch('');
      setDraggedId(null);
      setSaving(false);
    }
  }, [isOpen, tabs]);

  if (!isOpen) return null;

  // Move item between positions
  const moveItem = (fromIndex, toIndex) => {
    if (toIndex < 0 || toIndex >= items.length) return;
    const updated = [...items];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    setItems(updated);
  };

  const moveToTop = (index) => {
    if (index === 0) return;
    const updated = [...items];
    const [moved] = updated.splice(index, 1);
    updated.unshift(moved);
    setItems(updated);
  };

  const moveToBottom = (index) => {
    if (index === items.length - 1) return;
    const updated = [...items];
    const [moved] = updated.splice(index, 1);
    updated.push(moved);
    setItems(updated);
  };

  // Live Drag and Drop handlers with immediate shifting (يرحل لايف أثناء السحب بالماوس)
  const handleDragStart = (e, id) => {
    setDraggedId(id);
    lastHoveredRef.current = null;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (e, targetId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!draggedId || draggedId === targetId) return;
    if (lastHoveredRef.current === targetId) return;
    lastHoveredRef.current = targetId;

    setItems((prev) => {
      const fromIndex = prev.findIndex(t => t.id === draggedId);
      const toIndex = prev.findIndex(t => t.id === targetId);
      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return prev;
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return updated;
    });
  };

  const handleDragEnd = () => {
    lastHoveredRef.current = null;
    setDraggedId(null);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(items);
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setItems([...defaultTabs]);
  };

  // Filtered view for search
  const filteredIndices = items.map((item, index) => {
    const q = search.trim().toLowerCase();
    const match = !q || item.label?.toLowerCase().includes(q) || item.id?.toLowerCase().includes(q);
    return match ? index : null;
  }).filter(i => i !== null);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="تخصيص وترتيب صفحات القائمة الجانبية (Sidebar)"
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Helper Note Banner */}
        <div className="p-3.5 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/80 rounded-2xl flex items-start gap-3 shadow-2xs">
          <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5">
            <ArrowUpDown className="w-4 h-4" />
          </div>
          <div className="text-xs text-slate-700 leading-relaxed">
            <div className="font-bold text-slate-900 mb-0.5 flex items-center gap-2">
              <span>سحب وإفلات مباشر بالماوس مع ترحيل العناصر لحظياً:</span>
              <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.2 rounded-full">ترحيل فوري</span>
            </div>
            <div>
              اسحب أي صفحة بالماوس لأعلى أو لأسفل وستلاحظ أن باقي الصفحات <strong className="text-blue-700">ترحل وتفسح المكان تلقائياً</strong> إلى الموضع الذي تريده مباشرة.
            </div>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث عن صفحة لنقلها أو تغيير موقعها..."
            className="w-full pr-10 pl-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition-all"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute left-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Items List */}
        <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
          {filteredIndices.length === 0 ? (
            <div className="py-8 text-center text-slate-400 text-xs font-bold">
              لا توجد صفحات مطابقة لبحثك
            </div>
          ) : (
            filteredIndices.map((actualIndex) => {
              const tab = items[actualIndex];
              const Icon = tab.icon;
              const isFirst = actualIndex === 0;
              const isLast = actualIndex === items.length - 1;
              const isDragging = draggedId === tab.id;

              return (
                <div
                  key={tab.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, tab.id)}
                  onDragOver={(e) => handleDragOver(e, tab.id)}
                  onDragEnd={handleDragEnd}
                  className={`p-2.5 rounded-2xl border transition-all duration-150 flex items-center justify-between gap-3 select-none cursor-grab active:cursor-grabbing ${
                    isDragging
                      ? 'opacity-40 border-2 border-dashed border-blue-500 bg-blue-50 scale-[0.98] shadow-inner'
                      : 'bg-white hover:bg-slate-50/90 border-slate-200/90 shadow-2xs hover:border-slate-300'
                  }`}
                >
                  {/* Right side: Grip, Index, Icon, Label */}
                  <div className="flex items-center gap-2.5 min-w-0 pointer-events-none">
                    {/* Drag Handle */}
                    <div 
                      className="p-1 text-slate-400 hover:text-blue-600 rounded-lg transition-colors shrink-0"
                      title="اسحب بالماوس"
                    >
                      <GripVertical className="w-4 h-4" />
                    </div>

                    {/* Order Number Badge */}
                    <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200/80 text-slate-600 text-[11px] font-mono font-bold flex items-center justify-center shrink-0">
                      {actualIndex + 1}
                    </span>

                    {/* Tab Icon & Label */}
                    <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>

                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 truncate flex items-center gap-2">
                        <span>{tab.label}</span>
                        {tab.badge && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded-full font-mono font-bold bg-amber-100 text-amber-800">
                            {tab.badge}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        معرّف: {tab.id}
                      </div>
                    </div>
                  </div>

                  {/* Left side: Move Buttons */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isFirst}
                      onClick={(e) => { e.stopPropagation(); moveToTop(actualIndex); }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="نقل للبداية تماماً"
                    >
                      <ChevronsUp className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isFirst}
                      onClick={(e) => { e.stopPropagation(); moveItem(actualIndex, actualIndex - 1); }}
                      className="p-1.5 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-blue-50 disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="تحريك لأعلى"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isLast}
                      onClick={(e) => { e.stopPropagation(); moveItem(actualIndex, actualIndex + 1); }}
                      className="p-1.5 rounded-lg text-slate-600 hover:text-blue-700 hover:bg-blue-50 disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="تحريك لأسفل"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      disabled={isLast}
                      onClick={(e) => { e.stopPropagation(); moveToBottom(actualIndex); }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
                      title="نقل للنهاية تماماً"
                    >
                      <ChevronsDown className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Modal Footer */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            title="استعادة الترتيب التلقائي المعتمد من النظام"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الترتيب الافتراضي</span>
          </button>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              إلغاء
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ الترتيب'}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
