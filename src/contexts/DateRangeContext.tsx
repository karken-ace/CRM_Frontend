import React, { createContext, useContext, useState } from 'react';

export type DatePreset = 'today' | 'yesterday' | 'last_7d' | 'last_30d' | 'this_month';

const STORAGE_KEY = 'aces_date_preset';

interface DateRangeContextValue {
  datePreset: DatePreset;
  setDatePreset: (preset: DatePreset) => void;
}

function loadSaved(): DatePreset {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && ['today', 'yesterday', 'last_7d', 'last_30d', 'this_month'].includes(saved)) {
      return saved as DatePreset;
    }
  } catch {}
  return 'last_7d';
}

const DateRangeContext = createContext<DateRangeContextValue>({
  datePreset: 'last_7d',
  setDatePreset: () => {},
});

export const useDateRange = () => useContext(DateRangeContext);

export const DateRangeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [datePreset, setDatePresetState] = useState<DatePreset>(loadSaved);

  const setDatePreset = (preset: DatePreset) => {
    setDatePresetState(preset);
    try { localStorage.setItem(STORAGE_KEY, preset); } catch {}
  };

  return (
    <DateRangeContext.Provider value={{ datePreset, setDatePreset }}>
      {children}
    </DateRangeContext.Provider>
  );
};
