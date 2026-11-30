import type { SVGProps } from "react";

import { APP_BASE_NAME } from "../branding";

// Arca fork: the T3 mark is T3 Tools' trademark. This renders the product name in the system font.
// The name stays T3Wordmark so upstream call sites merge without edits.
export function T3Wordmark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      className={className}
      viewBox={`0 0 ${APP_BASE_NAME.length * 8.6} 12`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <text
        x="0"
        y="11"
        fill="currentColor"
        fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter Variable', sans-serif"
        fontSize="15.5"
        fontWeight="500"
        letterSpacing="-0.2"
      >
        {APP_BASE_NAME}
      </text>
    </svg>
  );
}
