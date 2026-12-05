/** WVBA / Academy Pro Shop palette: warm blacks, bone ink, one red. */
const warm = {
  50: '#faf8f4', 100: '#f4f1ea', 200: '#e4e0d7', 300: '#cfcbc3', 400: '#9b978e',
  500: '#77746d', 600: '#4b4945', 700: '#2a2a2f', 800: '#1b1b1e', 900: '#131315', 950: '#0a0a0b',
};
const red = {
  50: '#fff1f2', 100: '#ffe0e3', 200: '#ffc2c8', 300: '#ff8f9a', 400: '#ff5a68', 500: '#f43a4a',
  600: '#ef2637', 700: '#c81a2b', 800: '#9c0f1e', 900: '#5e0b14', 950: '#2f050a',
};

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './*.{ts,tsx}', './components/**/*.{ts,tsx}', './contexts/**/*.tsx', './hooks/**/*.ts'],
  theme: {
    extend: {
      colors: {
        slate: warm, gray: warm, zinc: warm, neutral: warm, stone: warm,
        red, blue: red, rose: red,
        ink: '#f4f1ea', bone: '#f4f1ea', mute: '#9b978e', line: '#2a2a2f',
        panel: '#131315', 'panel-2': '#1b1b1e', bg: '#0a0a0b',
      },
      fontFamily: {
        sans: ['Archivo', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};
