import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: { colors: { ink: "#17221e", moss: "#345d4b", paper: "#f6f7f2" }, fontFamily: { sans: ["Arial", "sans-serif"] } } },
  plugins: []
} satisfies Config;
