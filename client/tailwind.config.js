/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#040711',
          900: '#070B18',
          850: '#0B1124',
          800: '#101830',
          700: '#192445',
        },
        omnia: {
          cyan: '#22D3EE',
          purple: '#8B5CF6',
          indigo: '#6366F1',
          emerald: '#10B981',
          amber: '#F59E0B',
          rose: '#F43F5E',
        },
      },
      boxShadow: {
        glow: '0 0 40px -10px rgba(34, 211, 238, 0.25)',
        'glow-purple': '0 0 40px -10px rgba(139, 92, 246, 0.28)',
      },
    },
  },
  plugins: [],
};
