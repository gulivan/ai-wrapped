// Brand marks for models and agents: React rendering of src/shared/brands.ts.
import type { CSSProperties } from "react";
import { brandPath, type BrandId } from "@shared/brands";

export { BRAND_COLORS, brandForAgent, brandForModel, type BrandId } from "@shared/brands";

interface BrandLogoProps {
  brand: BrandId | null;
  /** Shown as a monogram when there is no logo. */
  name: string;
  size?: number | string;
  className?: string;
  style?: CSSProperties;
}

/** A brand mark, or a monogram disc when the brand is unknown. */
export const BrandLogo = ({ brand, name, size = "1em", className, style }: BrandLogoProps) => {
  if (brand) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        className={className}
        style={style}
        role="img"
        aria-label={name}
      >
        <path fill="currentColor" d={brandPath(brand)} />
      </svg>
    );
  }
  const letter = name.replace(/[^a-z0-9]/gi, "").charAt(0).toUpperCase() || "?";
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} style={style} role="img" aria-label={name}>
      <circle cx="12" cy="12" r="11" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <text x="12" y="16.4" textAnchor="middle" fontSize="12" fontWeight="800" fill="currentColor" fontFamily="inherit">
        {letter}
      </text>
    </svg>
  );
};
