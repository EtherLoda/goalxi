/* eslint-disable @next/next/no-img-element */
/**
 * Goalkeeper marker for squad rows (first team + academy). Uses the bitmap
 * glove at /icons/goalkeeper-glove.png. Match commentary keeps its own
 * SVG `SaveIcon`.
 */
export function GoalkeeperIcon({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/icons/goalkeeper-glove.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      className={className}
      style={{ width: size, height: size, objectFit: "contain" }}
    />
  );
}
