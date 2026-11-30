import type { Config } from "tailwindcss";
import { colors, focusRing, fonts, radius, spacing, typeScale } from "@vkm/tokens";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        chalk: colors.chalk,
        sheet: colors.sheet,
        ink: colors.ink,
        slate: colors.slate,
        signboard: colors.signboard,
        milestone: colors.milestone,
        brake: colors.brake,
        rule: colors.rule,
      },
      borderRadius: {
        input: radius.input,
        button: radius.button,
        panel: radius.panel,
        dialog: radius.dialog,
        sheet: radius.sheet,
        dot: radius.dot,
      },
      fontFamily: {
        sans: [fonts.body],
        condensed: [fonts.condensed],
      },
      fontSize: {
        13: [typeScale[13].fontSize, { lineHeight: typeScale[13].lineHeight }],
        14: [typeScale[14].fontSize, { lineHeight: typeScale[14].lineHeight }],
        15: [typeScale[15].fontSize, { lineHeight: typeScale[15].lineHeight }],
        16: [typeScale[16].fontSize, { lineHeight: typeScale[16].lineHeight }],
        19: [typeScale[19].fontSize, { lineHeight: typeScale[19].lineHeight }],
        23: [typeScale[23].fontSize, { lineHeight: typeScale[23].lineHeight }],
        28: [typeScale[28].fontSize, { lineHeight: typeScale[28].lineHeight }],
        34: [typeScale[34].fontSize, { lineHeight: typeScale[34].lineHeight }],
      },
      spacing: {
        ...spacing,
      },
      ringColor: {
        signboard: focusRing.color,
      },
      ringOffsetColor: {
        chalk: colors.chalk,
        sheet: colors.sheet,
      },
    },
  },
};

export default config;
