import { lazy, Suspense } from "react";
import type { NumberStyle } from "@shared/shareData";
import { CountUp, useStorySeen } from "./primitives";

const SplitFlapText = lazy(() => import("./rb/SplitFlapText"));
const EchoText = lazy(() => import("./rb/EchoText"));

const FLAP_GLYPHS = " 0123456789$€,.%:+-KMBkmhsdayour";

interface FancyNumberProps {
  value: number;
  format: (value: number) => string;
  /** How the number animates in. */
  look?: NumberStyle;
  className?: string;
  /** Echo colours (theme). */
  colors?: [string, string];
}

/**
 * A headline number. "count" counts up; "split-flap" flips in like a departure
 * board; "echo" lands with a trail of echoes that follow the pointer.
 */
export const FancyNumber = ({ value, format, look = "count", className, colors }: FancyNumberProps) => {
  const seen = useStorySeen();
  if (look === "count") return <CountUp value={value} format={format} className={className} />;
  const text = format(value);
  // Until the story is reached, hold the space so the layout doesn't jump.
  const placeholder = (
    <span className={`w-num ${className ?? ""}`} style={{ visibility: "hidden" }}>
      {text}
    </span>
  );
  if (!seen) return placeholder;
  return (
    <span className={`w-num w-fancy-num ${className ?? ""}`} aria-label={text}>
      <Suspense fallback={placeholder}>
        {look === "split-flap" ? (
          <SplitFlapText
            text={text}
            loop={false}
            padTo={0}
            charset={FLAP_GLYPHS}
            fontSize="0.86em"
            gap="0.05em"
            tileRadius="0.1em"
            flipsPerChar={7}
            stagger={0.05}
            tileColor="rgba(12,11,16,0.86)"
            textColor="#ffffff"
            glare={0.25}
            aria-hidden="true"
          />
        ) : (
          <EchoText
            text={text}
            fontSize="1em"
            fontWeight="inherit"
            color="currentColor"
            tint={colors?.[0] ?? "#7dd3fc"}
            echoColors={colors}
            echoes={9}
            offset={22}
            mode="both"
            trail="auto"
          />
        )}
      </Suspense>
    </span>
  );
};
