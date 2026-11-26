import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, Check, X } from 'lucide-react';

/**
 * Normalizes Arabic string for fuzzy matching (alif, yaa, taa marbouta, diacritics, punctuation).
 */
function normalizeArabic(text) {
  if (!text) return '';
  const arabicNumerals = '٠١٢٣٤٥٦٧٨٩';
  let t = String(text).trim().toLowerCase();
  for (let i = 0; i < 10; i++) {
    t = t.split(arabicNumerals[i]).join(String(i));
  }
  return t
    .replace(/[أإآاٱ]/g, 'ا')
    .replace(/[ةه]/g, 'ه')
    .replace(/[يىئ]/g, 'ي')
    .replace(/[ؤو]/g, 'و')
    .replace(/[ء]/g, '')
    .replace(/[ً-ٰٟ]/g, '') // Remove tashkeel
    .replace(/[ـ]/g, '') // Remove tatweel
    .replace(/[^\w\s\u0600-\u06FF0-9]/gi, ' ') // Replace punctuation with space, keep all numbers and Arabic/Latin letters
    .replace(/\s+/g, ' '); // Collapse spaces
}

function stripDefiniteArticle(word) {
  if (!word) return '';
  if (word.startsWith('ال') && word.length > 3) return word.slice(2);
  return word;
}

function matchToken(targetWord, queryWord) {
  if (!targetWord || !queryWord) return false;
  if (targetWord.includes(queryWord) || queryWord.includes(targetWord)) return true;
  const cleanTarget = stripDefiniteArticle(targetWord);
  const cleanQuery = stripDefiniteArticle(queryWord);
  if (cleanTarget.includes(cleanQuery) || cleanQuery.includes(cleanTarget)) return true;
  return false;
}

function computeMatchScore(opt, queryNorm) {
  if (!queryNorm) return 100;

  const labelNorm = normalizeArabic(opt.label);
  const subNorm = normalizeArabic(opt.sublabel);
  const valNorm = normalizeArabic(String(opt.value));
  const fullTarget = `${labelNorm} ${subNorm} ${valNorm}`.trim();

  // 1. Direct contiguous match
  if (labelNorm === queryNorm) return 1000;
  if (labelNorm.startsWith(queryNorm)) return 600;
  if (labelNorm.includes(queryNorm)) return 400;
  if (subNorm.includes(queryNorm) || valNorm.includes(queryNorm)) return 300;

  // 2. Tokenized match (all words in search query match somewhere in target)
  const targetWords = fullTarget.split(' ').filter(Boolean);
  const queryWords = queryNorm.split(' ').filter(Boolean);

  let matchedTokens = 0;
  for (const qWord of queryWords) {
    if (targetWords.some(tWord => matchToken(tWord, qWord))) {
      matchedTokens++;
    }
  }

  // If all query tokens matched
  if (matchedTokens === queryWords.length && queryWords.length > 0) {
    return 200 + matchedTokens * 10;
  }

  // If majority of tokens matched (partial token matching)
  if (matchedTokens > 0) {
    return (matchedTokens / queryWords.length) * 150;
  }

  // 3. Compact string match (ignoring all spaces and separators)
  const compactTarget = fullTarget.replace(/\s+/g, '');
  const compactQuery = queryNorm.replace(/\s+/g, '');
  if (compactTarget.includes(compactQuery)) return 180;

  // 4. Compact match without "ال"
  const strippedTarget = compactTarget.replace(/ال/g, '');
  const strippedQuery = compactQuery.replace(/ال/g, '');
  if (strippedTarget.includes(strippedQuery) || (strippedQuery.length > 2 && strippedTarget.includes(strippedQuery))) {
    return 140;
  }

  return 0;
}

/**
 * Reusable Searchable Select Component with top sticky search input and intelligent Arabic fuzzy search.
 */
export default function SearchableSelect({
  options = [],
  value,
  onChange,
  placeholder = '-- اختر من القائمة --',
  searchPlaceholder = 'ابحث في القائمة هنا...',
  disabled = false,
  required = false,
  clearable = true,
  className = '',
  buttonClassName = '',
  menuClassName = '',
  renderOption,
  renderSelected,
  actionButton,
  noResultsText = 'لا توجد نتائج مطابقة',
  autoFocus = false
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  // Normalize options array into { value, label, sublabel, icon, badge, disabled }
  const normalizedOptions = useMemo(() => {
    return options.map(opt => {
      if (typeof opt === 'string' || typeof opt === 'number') {
        return { value: opt, label: String(opt) };
      }
      return {
        value: opt.value !== undefined ? opt.value : opt.id,
        label: opt.label || opt.name || String(opt.value || ''),
        sublabel: opt.sublabel || opt.address || opt.company_name || opt.phone || '',
        badge: opt.badge || null,
        icon: opt.icon || null,
        disabled: Boolean(opt.disabled),
        raw: opt
      };
    });
  }, [options]);

  // Find currently selected option
  const selectedOption = useMemo(() => {
    if (value === null || value === undefined || value === '') return null;
    return normalizedOptions.find(opt => String(opt.value) === String(value)) || null;
  }, [normalizedOptions, value]);

  // Filter options based on intelligent Arabic fuzzy search & score ranking
  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return normalizedOptions;
    const queryNorm = normalizeArabic(searchQuery);

    const scored = [];
    for (const opt of normalizedOptions) {
      const score = computeMatchScore(opt, queryNorm);
      if (score > 0) {
        scored.push({ opt, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.map(s => s.opt);
  }, [normalizedOptions, searchQuery]);

  // Focus search input when dropdown opens
  useEffect(() => {
    if (isOpen) {
      setHighlightedIndex(0);
      const timer = setTimeout(() => {
        if (searchInputRef.current) {
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
      }, 30);
      return () => clearTimeout(timer);
    } else {
      setSearchQuery('');
    }
  }, [isOpen]);

  // Close when clicking outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside, true);
      document.addEventListener('touchstart', handleClickOutside, true);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside, true);
      document.removeEventListener('touchstart', handleClickOutside, true);
    };
  }, [isOpen]);

  // Keyboard navigation
  const handleKeyDown = (e) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev < filteredOptions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev > 0 ? prev - 1 : filteredOptions.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOptions[highlightedIndex] && !filteredOptions[highlightedIndex].disabled) {
        handleSelect(filteredOptions[highlightedIndex]);
      }
    }
  };

  const handleSelect = (option) => {
    if (option.disabled) return;
    onChange(option.value, option);
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange('', null);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full text-right ${className}`}
      onKeyDown={handleKeyDown}
      dir="rtl"
    >
      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen(prev => !prev)}
        className={`w-full px-3 py-2.5 bg-white border rounded-xl text-xs font-bold transition-all flex items-center justify-between cursor-pointer outline-none ${
          disabled
            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
            : isOpen
              ? 'border-blue-500 ring-2 ring-blue-500/20 bg-white shadow-xs'
              : selectedOption
                ? 'border-blue-300 bg-blue-50/40 text-blue-950 hover:border-blue-400'
                : 'border-slate-300 text-slate-700 hover:border-slate-400 bg-white'
        } ${buttonClassName}`}
      >
        <div className="flex items-center gap-2 truncate min-w-0 flex-1">
          {selectedOption ? (
            renderSelected ? (
              renderSelected(selectedOption)
            ) : (
              <div className="flex items-center gap-1.5 truncate">
                {selectedOption.icon && <span className="shrink-0">{selectedOption.icon}</span>}
                <span className="truncate font-bold text-slate-800">{selectedOption.label}</span>
                {selectedOption.sublabel && (
                  <span className="text-[11px] text-slate-500 truncate font-normal">
                    ({selectedOption.sublabel})
                  </span>
                )}
                {selectedOption.badge && (
                  <span className="px-1.5 py-0.5 text-[10px] bg-blue-100 text-blue-700 rounded-md font-medium shrink-0">
                    {selectedOption.badge}
                  </span>
                )}
              </div>
            )
          ) : (
            <span className="text-slate-400 font-medium truncate">{placeholder}</span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 mr-1.5">
          {clearable && selectedOption && !disabled && (
            <span
              role="button"
              tabIndex={0}
              onClick={handleClear}
              title="إلغاء الاختيار"
              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
              isOpen ? 'rotate-180 text-blue-600' : ''
            }`}
          />
        </div>
      </button>

      {/* Dropdown Menu Popover */}
      {isOpen && (
        <div
          className={`absolute top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden divide-y divide-slate-100 animate-in fade-in zoom-in-95 duration-100 ${menuClassName}`}
        >
          {/* Top Search Input Box (خانة بحث في أول القائمة) */}
          <div className="p-2.5 bg-slate-50/95 sticky top-0 z-20 border-b border-slate-100">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                placeholder={searchPlaceholder}
                className="w-full pr-9 pl-8 py-1.5 text-xs bg-white border border-slate-200 rounded-xl font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {actionButton && (
              <div className="mt-2 pt-1 border-t border-slate-200/60 flex items-center justify-between">
                {actionButton}
              </div>
            )}
          </div>

          {/* Options List */}
          <div
            ref={listRef}
            className="max-h-60 overflow-y-auto divide-y divide-slate-50 overscroll-contain"
          >
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, idx) => {
                const isSelected = selectedOption && String(selectedOption.value) === String(opt.value);
                const isHighlighted = idx === highlightedIndex;

                return (
                  <div
                    key={opt.value !== undefined ? opt.value : idx}
                    onClick={() => handleSelect(opt)}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`p-2.5 flex items-center justify-between transition-colors text-right cursor-pointer ${
                      opt.disabled
                        ? 'opacity-50 cursor-not-allowed bg-slate-50'
                        : isSelected
                          ? 'bg-blue-50/80 text-blue-900 font-bold'
                          : isHighlighted
                            ? 'bg-slate-50 text-slate-900 font-medium'
                            : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    {renderOption ? (
                      renderOption(opt, isSelected)
                    ) : (
                      <div className="flex items-center gap-2 truncate min-w-0 flex-1">
                        {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                        <div className="truncate">
                          <div className="text-xs font-bold leading-tight truncate">
                            {opt.label}
                          </div>
                          {opt.sublabel && (
                            <div className="text-[11px] text-slate-500 font-normal leading-tight mt-0.5 truncate">
                              {opt.sublabel}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 shrink-0 mr-2">
                      {opt.badge && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-600 rounded-md">
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && (
                        <Check className="w-4 h-4 text-blue-600 shrink-0" />
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-6 text-center text-slate-400 text-xs">
                <Search className="w-6 h-6 mx-auto mb-2 text-slate-300 opacity-60" />
                <p className="font-bold">{noResultsText}</p>
                {searchQuery && (
                  <p className="text-[11px] text-slate-400 mt-1">
                    لم نجد أي عنصر يطابق «{searchQuery}»
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
