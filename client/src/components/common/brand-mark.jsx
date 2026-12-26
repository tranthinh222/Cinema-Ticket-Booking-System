import { useId } from "react";
import { cn } from "@/lib/utils";

const holes = [
	[19.88, 10.66, "#ff4d8d"],
	[22.28, 18.04, "#ff9f1c"],
	[16, 22.6, "#2ec4b6"],
	[9.72, 18.04, "#3a86ff"],
	[12.12, 10.66, "#8b5cf6"],
];

// The StarReel mark: a film reel with multicolour holes around a star. Shared with public/favicon.svg.
export function BrandMark({ className }) {
	const ring = useId();
	return (
		<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={cn("size-8 shrink-0", className)}>
			<defs>
				<linearGradient id={ring} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor="#ff4d8d" />
					<stop offset=".5" stopColor="#ff9f1c" />
					<stop offset="1" stopColor="#ffd23f" />
				</linearGradient>
			</defs>
			<rect width="32" height="32" rx="8" fill="#1f1a45" />
			<circle cx="16" cy="16" r="12" fill={`url(#${ring})`} />
			<circle cx="16" cy="16" r="10.2" fill="#fff8ee" />
			{holes.map(([cx, cy, fill]) => <circle key={fill} cx={cx} cy={cy} r="2.3" fill={fill} />)}
			<path fill={`url(#${ring})`} d="M16 12.4 16.88 14.79 19.42 14.89 17.43 16.46 18.12 18.91 16 17.5 13.88 18.91 14.57 16.46 12.58 14.89 15.12 14.79Z" />
		</svg>
	);
}

// "StarReel" with a warm gradient on "Star"; darker stops on light backgrounds keep WCAG AA contrast.
export function BrandName({ className }) {
	return (
		<span className={cn("tracking-tight", className)}>
			<span className="bg-gradient-to-r from-[#c2185b] to-[#b45309] bg-clip-text text-transparent dark:from-[#ff6b9d] dark:to-[#ffb347]">Star</span>
			<span>Reel</span>
		</span>
	);
}
