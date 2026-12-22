import React from 'react';

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  hover?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const padMap = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export function GlassCard({ hover = false, padding = 'md', className = '', children, ...rest }: GlassCardProps) {
  return (
    <div
      className={`${hover ? 'glass-panel-hover' : 'glass-panel'} ${padMap[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
