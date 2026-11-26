import React, { useEffect, useState, useRef } from 'react';
import { 
  Play, Pause, RotateCcw, FastForward, Clock, 
  ChevronRight, ChevronLeft, Calendar 
} from 'lucide-react';

export default function RouteReplayController({
  trail = [],
  onStepChange,
  tripInfo
}) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [speedMultiplier, setSpeedMultiplier] = useState(2); // 1x, 2x, 5x, 10x
  const timerRef = useRef(null);

  const totalPoints = trail.length;

  // Trigger step change whenever index changes
  useEffect(() => {
    if (trail[currentIndex] && onStepChange) {
      onStepChange(trail[currentIndex], currentIndex);
    }
  }, [currentIndex, trail, onStepChange]);

  // Animation playback loop
  useEffect(() => {
    if (isPlaying && totalPoints > 1) {
      const intervalMs = Math.max(100, Math.floor(1000 / speedMultiplier));

      timerRef.current = setInterval(() => {
        setCurrentIndex((prev) => {
          if (prev >= totalPoints - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, intervalMs);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPlaying, totalPoints, speedMultiplier]);

  const handleTogglePlay = () => {
    if (currentIndex >= totalPoints - 1) {
      setCurrentIndex(0);
    }
    setIsPlaying(!isPlaying);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setCurrentIndex(0);
  };

  const currentPoint = trail[currentIndex] || {};

  return (
    <div className="bg-slate-900/90 backdrop-blur-md border border-white/15 rounded-3xl p-4 text-white shadow-2xl space-y-3">
      {/* Top Header / Meta */}
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-cyan-400" />
          <span className="font-bold">استرجاع مسار الرحلة المسجلة (Replay Mode)</span>
          {tripInfo && (
            <span className="bg-blue-600/40 text-blue-200 px-2 py-0.5 rounded-full font-mono text-[11px]">
              رحلة #{tripInfo.id}
            </span>
          )}
        </div>

        <div className="text-slate-300 font-mono text-[11px]" dir="ltr">
          {currentPoint.recorded_at 
            ? new Date(currentPoint.recorded_at).toLocaleTimeString('ar-EG') 
            : '00:00:00'} ({currentIndex + 1} / {totalPoints})
        </div>
      </div>

      {/* Scrubber Progress Slider */}
      <div className="space-y-1">
        <input
          type="range"
          min="0"
          max={Math.max(0, totalPoints - 1)}
          value={currentIndex}
          onChange={(e) => {
            setIsPlaying(false);
            setCurrentIndex(parseInt(e.target.value, 10));
          }}
          className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-cyan-400"
        />
        <div className="flex justify-between text-[10px] text-slate-400 font-mono">
          <span>البداية: {trail[0]?.recorded_at ? new Date(trail[0].recorded_at).toLocaleTimeString('ar-EG') : '00:00'}</span>
          <span>النهاية: {trail[totalPoints - 1]?.recorded_at ? new Date(trail[totalPoints - 1].recorded_at).toLocaleTimeString('ar-EG') : '00:00'}</span>
        </div>
      </div>

      {/* Control Buttons */}
      <div className="flex items-center justify-between pt-1">
        {/* Left: Playback buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleReset}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 transition-colors cursor-pointer"
            title="إعادة للبداية"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            onClick={() => {
              setIsPlaying(false);
              setCurrentIndex(prev => Math.max(0, prev - 1));
            }}
            disabled={currentIndex === 0}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 disabled:opacity-30 transition-colors cursor-pointer"
            title="الخطوة السابقة"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            onClick={handleTogglePlay}
            className={`px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition-all shadow-lg cursor-pointer ${
              isPlaying
                ? 'bg-amber-500 hover:bg-amber-600 text-slate-900 shadow-amber-500/25'
                : 'bg-cyan-500 hover:bg-cyan-600 text-slate-900 shadow-cyan-500/25'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="w-4 h-4 fill-slate-900" />
                <span className="text-xs">إيقاف مؤقت</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-slate-900" />
                <span className="text-xs">{currentIndex >= totalPoints - 1 ? 'إعادة التشغيل' : 'تشغيل العرض'}</span>
              </>
            )}
          </button>

          <button
            onClick={() => {
              setIsPlaying(false);
              setCurrentIndex(prev => Math.min(totalPoints - 1, prev + 1));
            }}
            disabled={currentIndex >= totalPoints - 1}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 disabled:opacity-30 transition-colors cursor-pointer"
            title="الخطوة التالية"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Speed Multiplier */}
        <div className="flex items-center gap-1.5 bg-black/40 p-1 rounded-xl text-xs font-bold border border-white/10">
          {[1, 2, 5, 10].map((mult) => (
            <button
              key={mult}
              onClick={() => setSpeedMultiplier(mult)}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                speedMultiplier === mult
                  ? 'bg-cyan-500 text-slate-900 font-black shadow-xs'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {mult}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
