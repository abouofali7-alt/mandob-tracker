import React, { useState, useEffect } from 'react';
import Modal from '../Modal';
import { api } from '../../services/api';
import { 
  Key, Link2, Copy, Check, Send, Sparkles, ExternalLink, 
  HelpCircle, ShieldCheck, AlertCircle, ArrowUpRight 
} from 'lucide-react';

const buildBlueprintCode = (origin, webhookSecret = '') => `{
  "name": "Smart-Rep-Tracking-Mapbox-Make",
  "flow": [
    {
      "id": 1,
      "module": "gateway:CustomWebHook"
    },
    {
      "id": 2,
      "module": "google-sheets:addRow",
      "parameters": {
        "spreadsheetId": "YOUR_SHEET_ID",
        "sheet": "Sheet1"
      }
    },
    {
      "id": 3,
      "module": "http:ActionMakeRequest",
      "parameters": {
        "url": "${origin}/api/tracking/make-webhook",
        "method": "POST",
        "headers": [
          {
            "name": "X-Webhook-Secret",
            "value": "${webhookSecret || 'YOUR_INBOUND_WEBHOOK_SECRET'}"
          }
        ]
      }
    }
  ]
}`;

export default function MakeIntegrationGuideModal({ onClose, onSaved }) {
  const [mapboxToken, setMapboxToken] = useState('');
  const [makeWebhookUrl, setMakeWebhookUrl] = useState('');
  const [inboundWebhookSecret, setInboundWebhookSecret] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedBlueprint, setCopiedBlueprint] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testingPing, setTestingPing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const systemTargetWebhookUrl = `${window.location.origin}/api/tracking/make-webhook`;

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    try {
      const res = await api.getTrackingConfig();
      if (res.success) {
        setMapboxToken(res.mapboxToken || '');
        setMakeWebhookUrl(res.makeWebhookUrl || '');
        setInboundWebhookSecret(res.inboundWebhookSecret || '');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg('');
    try {
      const res = await api.saveTrackingConfig({ mapboxToken, makeWebhookUrl });
      if (res.success) {
        setStatusMsg('✅ تم حفظ إعدادات Mapbox و Make بنجاح!');
        if (onSaved) onSaved({ mapboxToken, makeWebhookUrl });
        setTimeout(() => setStatusMsg(''), 4000);
      }
    } catch (err) {
      alert(err.message || 'فشل في حفظ الإعدادات');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyBlueprint = () => {
    navigator.clipboard.writeText(buildBlueprintCode(window.location.origin, inboundWebhookSecret));
    setCopiedBlueprint(true);
    setTimeout(() => setCopiedBlueprint(false), 3000);
  };

  const handleCopySystemWebhook = () => {
    navigator.clipboard.writeText(systemTargetWebhookUrl);
    setCopiedWebhookUrl(true);
    setTimeout(() => setCopiedWebhookUrl(false), 3000);
  };

  const handleCopyInboundSecret = () => {
    if (!inboundWebhookSecret) return;
    navigator.clipboard.writeText(inboundWebhookSecret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 3000);
  };

  const handleSendTestPing = async () => {
    if (!makeWebhookUrl) {
      alert('يرجى حفظ رابط الـ Make Webhook أولاً قبل إجراء الاختبار.');
      return;
    }

    setTestingPing(true);
    setTestResult(null);

    try {
      const pingData = {
        rep_id: 2,
        latitude: 30.0444,
        longitude: 31.2357,
        speed: 42.5,
        heading: 90,
        battery: 92,
        trip_id: null,
        timestamp: new Date().toISOString(),
        test_source: 'System Webhook Diagnostic Ping'
      };

      const res = await api.sendToMakeWebhook(pingData);
      setTestResult({
        success: true,
        message: res.message || 'تم إرسال الإشعار لـ Make بنجاح!',
        status: res.status
      });
    } catch (err) {
      setTestResult({
        success: false,
        message: err.message || 'فشل الاتصال برابط الـ Webhook'
      });
    } finally {
      setTestingPing(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="⚙️ إعدادات وتكامل نظام التتبع (Mapbox & Make)"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-6 text-sm text-slate-700">
        {/* Intro Banner */}
        <div className="bg-linear-to-r from-blue-600 via-indigo-600 to-cyan-600 text-white p-4 rounded-2xl shadow-md">
          <div className="flex items-center gap-2.5 font-bold text-base mb-1">
            <Sparkles className="w-5 h-5 text-cyan-300" />
            <span>معمارية التتبع الذكي: Mapbox GL JS + Make (Integromat)</span>
          </div>
          <p className="text-xs text-blue-100 leading-relaxed">
            يستقبل سيناريو Make إحداثيات الـ GPS من أجهزة وهواتف المناديب، ويقوم بحفظها سحابياً في Google Sheets، ثم يُمرر الإحداثية الحية لرابط نظامنا لعرضها فورياً على خريطة Mapbox ثلاثية الأبعاد.
          </p>
        </div>

        {/* 3 Step Visual Guide */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
            <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">1</div>
            <div className="font-bold text-xs text-slate-900">إنشاء Webhook في Make</div>
            <p className="text-[11px] text-slate-500">
              اختر موديول <b>Custom Webhook</b> لإنشاء رابط استقبال الإحداثيات وضعه في الحقل بالأسفل.
            </p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
            <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center">2</div>
            <div className="font-bold text-xs text-slate-900">ربط Google Sheets</div>
            <p className="text-[11px] text-slate-500">
              أضف موديول <b>Add a row</b> لحفظ السجل وتاريخ كل إحداثية في إكسيل سحابي.
            </p>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
            <div className="w-6 h-6 rounded-full bg-cyan-100 text-cyan-700 font-bold text-xs flex items-center justify-center">3</div>
            <div className="font-bold text-xs text-slate-900">التمرير للنظام عبر HTTP</div>
            <p className="text-[11px] text-slate-500">
              أضف موديول <b>HTTP Make a request</b> وأرسل الـ Payload لرابط الـ Webhook الخاص بنظامنا.
            </p>
          </div>
        </div>

        {/* System Target Webhook URL Box */}
        <div className="p-4 bg-slate-100/80 border border-slate-200 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-blue-600" />
              <span>رابط استقبال النظام (ضعه في موديول HTTP داخل سيناريو Make):</span>
            </span>
            <button
              onClick={handleCopySystemWebhook}
              className="text-xs text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 bg-white px-2.5 py-1 rounded-lg border border-slate-200 cursor-pointer shadow-xs"
            >
              {copiedWebhookUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedWebhookUrl ? 'تم النسخ' : 'نسخ الرابط'}</span>
            </button>
          </div>
          <div className="bg-white p-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-700 select-all break-all" dir="ltr">
            {systemTargetWebhookUrl}
          </div>

          {inboundWebhookSecret && (
            <div className="pt-2 border-t border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>مفتاح الحماية للـ Header (<code className="font-mono text-indigo-700">X-Webhook-Secret</code>):</span>
                </span>
                <button
                  type="button"
                  onClick={handleCopyInboundSecret}
                  className="text-xs text-emerald-700 hover:text-emerald-900 font-bold flex items-center gap-1 bg-white px-2.5 py-1 rounded-lg border border-slate-200 cursor-pointer shadow-xs"
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSecret ? 'تم النسخ' : 'نسخ المفتاح'}</span>
                </button>
              </div>
              <div className="bg-white p-2.5 rounded-xl border border-emerald-200 text-xs font-mono text-slate-800 select-all break-all" dir="ltr">
                {inboundWebhookSecret}
              </div>
            </div>
          )}
        </div>

        {/* Settings Form */}
        <form onSubmit={handleSave} className="space-y-4">
          {/* Mapbox Token Field */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Key className="w-4 h-4 text-indigo-600" />
                <span>مفتاح الوصول العام لـ Mapbox (Access Token):</span>
              </label>
              <a
                href="https://account.mapbox.com/access-tokens/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-blue-600 hover:underline flex items-center gap-1"
              >
                <span>إنشاء توكن مجاني من Mapbox</span>
                <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
            <input
              type="text"
              value={mapboxToken}
              onChange={(e) => setMapboxToken(e.target.value)}
              placeholder="pk.eyJ1IjoieW91ci11c2VybmFtZSI..."
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
              dir="ltr"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              * يُنصح باستخدام Public Token يبدأ بـ (pk.) وتقييده بنطاق موقعك (URL Restrictions) من لوحة Mapbox للأمان. (في حال تركه فارغاً يعمل النظام تلقائياً بـ Token تجريبي).
            </p>
          </div>

          {/* Make Webhook URL Field */}
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-cyan-600" />
              <span>رابط الـ Webhook الخاص بسيناريو Make (اختياري - للاختبار وإرسال التنبيهات من النظام):</span>
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={makeWebhookUrl}
                onChange={(e) => setMakeWebhookUrl(e.target.value)}
                placeholder="https://hook.eu2.make.com/xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono"
                dir="ltr"
              />
              <button
                type="button"
                onClick={handleSendTestPing}
                disabled={testingPing || !makeWebhookUrl}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5 text-cyan-400" />
                <span>{testingPing ? 'جاري الإرسال...' : 'اختبار Ping'}</span>
              </button>
            </div>
          </div>

          {/* Test Ping Diagnostic Banner */}
          {testResult && (
            <div className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
              testResult.success
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}>
              {testResult.success ? <ShieldCheck className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-rose-600" />}
              <span>{testResult.message}</span>
            </div>
          )}

          {statusMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold">
              {statusMsg}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={handleCopyBlueprint}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedBlueprint ? 'تم نسخ كود الـ Blueprint!' : 'نسخ كود سيناريو Make الجاهز'}</span>
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-xl text-xs font-bold cursor-pointer"
              >
                إغلاق
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 cursor-pointer"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </Modal>
  );
}
