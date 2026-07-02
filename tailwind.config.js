export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // New design system
        bg: '#F7F7F5',
        surface: {
          DEFAULT: '#FFFFFF',
          2: '#EFEEEB',
          border: '#E2E1DD',
          // Legacy alias
          subtle: '#F9FAFB',
        },
        text: {
          primary: '#1A1A18',
          secondary: '#6B6B67',
          muted: '#A0A09C',
        },
        critical: {
          DEFAULT: '#D63030',
          bg: '#FFF0F0',
        },
        warning: {
          DEFAULT: '#C47B00',
          bg: '#FFF8E6',
        },
        scale: {
          DEFAULT: '#1A7A4A',
          bg: '#EDFAF3',
        },
        info: {
          DEFAULT: '#1A5FA0',
          bg: '#EBF3FF',
        },
        accent: '#3B5BDB',
        // Legacy tokens for un-migrated pages
        brand: {
          DEFAULT: '#399BDB',
          light: '#E9F4FB',
          dark: '#2A82BF',
        },
        sidebar: {
          bg: '#FFFFFF',
          border: '#F0F0F0',
          'item-text': '#111827',
          'item-icon': '#9CA3AF',
        },
        primary: {
          DEFAULT: '#399BDB',
          light: '#E9F4FB',
          dark: '#2A82BF',
        },
      },
      fontFamily: {
        display: ['Syne', 'sans-serif'],
        sans: ['DM Sans', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        xl: '0.75rem',
        '2xl': '1rem',
      },
    },
  },
  plugins: [],
}
