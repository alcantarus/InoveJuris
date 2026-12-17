import React from 'react';

export const SettingsSkeleton = () => (
  <div className="space-y-4 sm:space-y-6 animate-pulse">
    <div className="h-8 w-1/3 rounded-lg bg-[#e8eef6]"></div>
    <div className="h-4 w-2/3 rounded-lg bg-[#eef2f8]"></div>
    <div className="grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-2">
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className="h-20 rounded-2xl sm:h-24 border border-[#e3e8f2] bg-white shadow-[0_10px_30px_rgba(20,35,70,0.04)]" />
      ))}
    </div>
  </div>
);
