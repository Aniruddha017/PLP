import { useState, useRef, useEffect, useMemo } from 'react';
import { AKTU_COLLEGES } from '../../data/aktuColleges';
import { CaretDown, Check, MagnifyingGlass, MapPin } from '../icons';

/**
 * Searchable AKTU College Toggle Selector
 * Supports 'dark' (OnboardingView) and 'light' (ProfileModal) themes,
 * plus an optional manual fallback if the student's college isn't in the list.
 */
export const CollegeSelector = ({
  value,
  onChange,
  theme = 'dark',
  placeholder = 'Select your AKTU college...',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [isCustomMode, setIsCustomMode] = useState(() => {
    if (!value) return false;
    return !AKTU_COLLEGES.some((c) => c.name === value);
  });

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const isDark = theme === 'dark';

  // Close on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Focus search input when dropdown opens
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen]);

  const filteredColleges = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return AKTU_COLLEGES;
    return AKTU_COLLEGES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [search]);

  const handleSelectCollege = (collegeName) => {
    setIsCustomMode(false);
    onChange(collegeName);
    setIsOpen(false);
    setSearch('');
  };

  if (isCustomMode) {
    return (
      <div className="space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Enter your college / university name..."
            className={
              isDark
                ? 'flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-white focus:ring-1 focus:ring-white transition-colors'
                : 'flex-1 rounded-xl border border-zinc-200 px-3.5 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-zinc-900 transition-colors'
            }
          />
          <button
            type="button"
            onClick={() => {
              setIsCustomMode(false);
              setIsOpen(true);
            }}
            className={
              isDark
                ? 'px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 transition-colors cursor-pointer shrink-0'
                : 'px-3 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-700 transition-colors cursor-pointer shrink-0'
            }
          >
            AKTU List
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      {/* Toggle Trigger */}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        onClick={() => setIsOpen((prev) => !prev)}
        className={
          isDark
            ? `w-full bg-zinc-950 border rounded-xl px-4 py-3 text-sm text-left flex items-center justify-between gap-3 transition-colors cursor-pointer active:scale-[0.995] ${
                isOpen ? 'border-white ring-1 ring-white' : 'border-zinc-800 hover:border-zinc-700'
              }`
            : `w-full bg-white border rounded-xl px-3.5 py-2 text-sm text-left flex items-center justify-between gap-3 transition-colors cursor-pointer active:scale-[0.995] ${
                isOpen ? 'border-zinc-900 ring-1 ring-zinc-900' : 'border-zinc-200 hover:border-zinc-300'
              }`
        }
      >
        <span className={`truncate ${value ? (isDark ? 'text-white' : 'text-zinc-900') : isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
          {value || placeholder}
        </span>
        <CaretDown
          size={16}
          className={`shrink-0 transition-transform duration-150 ${
            isDark ? 'text-zinc-400' : 'text-zinc-500'
          } ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <div
          role="listbox"
          className={
            isDark
              ? 'absolute z-50 mt-2 w-full rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl overflow-hidden'
              : 'absolute z-50 mt-2 w-full rounded-2xl bg-white border border-zinc-200 shadow-xl overflow-hidden'
          }
        >
          {/* Search Input */}
          <div className={`p-2.5 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
            <div className="relative">
              <MagnifyingGlass
                size={15}
                className={`absolute left-3 top-1/2 -translate-y-1/2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search AKTU colleges by name, city, or code..."
                className={
                  isDark
                    ? 'w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-600'
                    : 'w-full bg-zinc-50 border border-zinc-200 rounded-xl pl-9 pr-3 py-2 text-xs text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-zinc-400'
                }
              />
            </div>
          </div>

          {/* College Options */}
          <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
            {filteredColleges.length > 0 ? (
              filteredColleges.map((college) => {
                const isSelected = value === college.name;
                return (
                  <button
                    key={`${college.code}-${college.name}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelectCollege(college.name)}
                    className={
                      isDark
                        ? `w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected ? 'bg-zinc-800 text-white' : 'text-zinc-300 hover:bg-zinc-800/60'
                          }`
                        : `w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSelected ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-700 hover:bg-zinc-50'
                          }`
                    }
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{college.name}</div>
                      <div className={`text-[10px] flex items-center gap-2 mt-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        <span className="inline-flex items-center gap-0.5">
                          <MapPin size={10} />
                          {college.city}
                        </span>
                        <span>•</span>
                        <span>Code: {college.code}</span>
                        <span>•</span>
                        <span>{college.type}</span>
                      </div>
                    </div>
                    {isSelected && (
                      <Check size={14} weight="bold" className={isDark ? 'text-emerald-400 shrink-0' : 'text-emerald-600 shrink-0'} />
                    )}
                  </button>
                );
              })
            ) : (
              <div className={`px-3 py-6 text-center text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                No AKTU college matched "{search}"
              </div>
            )}
          </div>

          {/* Manual Fallback Footer */}
          <div className={`p-2 border-t ${isDark ? 'border-zinc-800 bg-zinc-950/60' : 'border-zinc-100 bg-zinc-50'}`}>
            <button
              type="button"
              onClick={() => {
                setIsCustomMode(true);
                setIsOpen(false);
                setSearch('');
              }}
              className={
                isDark
                  ? 'w-full text-center py-1.5 text-[11px] font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer'
                  : 'w-full text-center py-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 transition-colors cursor-pointer'
              }
            >
              Other / My college is not listed (Enter manually)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
