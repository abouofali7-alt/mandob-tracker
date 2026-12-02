import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

function isChunkLoadError(error) {
  const msg = String(error?.message || error || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Loading chunk') ||
    msg.includes('ChunkLoadError')
  );
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    if (isChunkLoadError(error) && typeof window !== 'undefined') {
      const lastReload = Number(sessionStorage.getItem('chunk_reload_at') || 0);
      if (Date.now() - lastReload > 10000) {
        sessionStorage.setItem('chunk_reload_at', String(Date.now()));
        window.location.reload();
      }
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const chunkErr = isChunkLoadError(this.state.error);
      return (
        <div className="min-h-[400px] flex flex-col items-center justify-center p-6 bg-white rounded-2xl border border-rose-200 text-center shadow-xs">
          <div className="w-14 h-14 bg-rose-50 text-rose-500 rounded-2xl flex items-center justify-center mb-4">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-800 mb-1">
            {chunkErr ? 'تم نشر تحديث جديد للنظام' : 'حدث خطأ غير متوقع في عرض هذه الشاشة'}
          </h3>
          <p className="text-xs text-slate-500 mb-4 max-w-md">
            {chunkErr
              ? 'يرجى إعادة تحميل الصفحة لتشغيل أحدث إصدار من هذه الشاشة.'
              : (this.state.error?.message || 'تعذر تحميل بيانات الشاشة بشكل سليم.')}
          </p>
          <button
            onClick={this.handleReload}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs flex items-center gap-2 cursor-pointer shadow-md transition-all"
          >
            <RefreshCw className="w-4 h-4" />
            <span>إعادة تحميل الصفحة</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
