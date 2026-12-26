import { useId } from "react";
import { cn } from "@/lib/utils";
import { comboContents } from "./combo-contents";

const backgrounds = [
	["#ff6b9d", "#ff9f5a"],
	["#7c5cf0", "#3a86ff"],
	["#14b8a6", "#3a86ff"],
	["#ff9f5a", "#ffc94a"],
	["#c2185b", "#7c5cf0"],
];
const cupColors = ["#e63946", "#2563eb", "#0d9488"];
const BUCKET = { width: 72, height: 84 };
const CUP = { width: 38, height: 74 };

// Popcorn puffs piled into a dome above the bucket rim: [x, y, radius].
const puffs = [
	[12, 30, 9], [24, 24, 10], [37, 21, 11], [50, 24, 10], [61, 30, 9],
	[18, 16, 9], [31, 11, 10], [44, 12, 10], [56, 18, 9], [37, 3, 9], [25, 5, 7], [50, 5, 7],
];

function Star({ cx, cy, r, fill }) {
	const points = Array.from({ length: 10 }, (_, index) => {
		const angle = (Math.PI / 5) * index - Math.PI / 2;
		const radius = index % 2 ? r * 0.45 : r;
		return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
	});
	return <polygon points={points.join(" ")} fill={fill} />;
}

function Bucket({ id, accent }) {
	const box = "M5 34h62l-7 50H12Z";
	return (
		<g>
			{puffs.map(([cx, cy, r], index) => (
				<g key={index}>
					<circle cx={cx} cy={cy + 6} r={r} fill={index % 4 === 1 ? "#ffe39a" : "#fff7dc"} stroke="#e8b84a" strokeWidth="1.2" />
					<circle cx={cx - r * 0.35} cy={cy + 6 - r * 0.35} r={r * 0.28} fill="#ffffff" opacity="0.9" />
				</g>
			))}
			<clipPath id={`${id}-box`}><path d={box} /></clipPath>
			<path d={box} fill="#ffffff" />
			<g clipPath={`url(#${id}-box)`}>
				{[0, 1, 2, 3, 4].map((index) => <rect key={index} x={4 + index * 14} y="30" width="7" height="60" fill={accent} transform="skewX(-4)" />)}
				<rect x="40" y="30" width="34" height="60" fill="#000000" opacity="0.1" />
			</g>
			<rect x="2" y="30" width="68" height="9" rx="3" fill={accent} />
			<rect x="2" y="30" width="68" height="3" rx="1.5" fill="#ffffff" opacity="0.35" />
			<circle cx="36" cy="58" r="10" fill="#ffffff" stroke={accent} strokeWidth="2" />
			<Star cx={36} cy={58} r={6.5} fill="#ffb627" />
		</g>
	);
}

function Cup({ id, color }) {
	const body = "M4 18h30l-4 56H8Z";
	return (
		<g>
			<path d="M23 -4 29 12" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" />
			<path d="M23 -4 29 12" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray="3 3" />
			<path d="M6 12q13-10 26 0Z" fill="#ffffff" opacity="0.92" />
			<rect x="1" y="11" width="36" height="8" rx="4" fill="#ffffff" />
			<clipPath id={`${id}-cup`}><path d={body} /></clipPath>
			<path d={body} fill={color} />
			<g clipPath={`url(#${id}-cup)`}>
				<rect x="8" y="18" width="5" height="56" fill="#ffffff" opacity="0.28" />
				<rect x="22" y="18" width="14" height="56" fill="#000000" opacity="0.12" />
			</g>
			<circle cx="19" cy="46" r="8.5" fill="#ffffff" />
			<Star cx={19} cy={46} r={5.5} fill={color} />
		</g>
	);
}

// Cups stand behind, buckets in front; the group is scaled to always fit the frame.
function layout({ cups, buckets, large }) {
	const front = Array.from({ length: Math.min(buckets, 2) }, () => "bucket");
	const back = Array.from({ length: Math.min(cups, 3) }, () => "cup");
	const order = [];
	if (back.length) order.push(back.shift());
	for (const item of front) {
		order.push(item);
		if (back.length) order.push(back.shift());
	}
	order.push(...back);
	const overlap = order.length > 1 ? 12 : 0;
	let x = 0;
	const items = order.map((kind) => {
		const size = kind === "bucket" ? BUCKET : CUP;
		const item = { kind, x, width: size.width, height: size.height };
		x += size.width - overlap;
		return item;
	});
	const width = x + overlap;
	const height = Math.max(...items.map((item) => item.height)) + 14;
	const scale = Math.min(150 / width, 92 / height) * (large ? 1 : 0.92);
	return { items, width, height, scale };
}

// A drawn illustration for combos without a photo, built from what the description mentions.
export function ComboArt({ combo, className }) {
	const id = useId().replace(/:/g, "");
	const [from, to] = backgrounds[(combo.id ?? 0) % backgrounds.length];
	const { items, width, scale } = layout(comboContents(`${combo.name ?? ""} ${combo.description ?? ""}`));
	const floor = 112;
	const ordered = [...items.filter((item) => item.kind === "cup"), ...items.filter((item) => item.kind === "bucket")];
	let cupIndex = 0;
	return (
		<svg viewBox="0 0 200 125" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className={cn("block", className)}>
			<defs>
				<linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor={from} />
					<stop offset="1" stopColor={to} />
				</linearGradient>
				<radialGradient id={`${id}-glow`} cx="0.5" cy="0.55" r="0.55">
					<stop offset="0" stopColor="#ffffff" stopOpacity="0.45" />
					<stop offset="1" stopColor="#ffffff" stopOpacity="0" />
				</radialGradient>
			</defs>
			<rect width="200" height="125" fill={`url(#${id}-bg)`} />
			<ellipse cx="100" cy="70" rx="95" ry="60" fill={`url(#${id}-glow)`} />
			<Star cx={26} cy={24} r={5} fill="#ffffff" />
			<Star cx={174} cy={30} r={4} fill="#ffffff" />
			<Star cx={160} cy={14} r={2.5} fill="#ffffff" />
			<Star cx={40} cy={50} r={2.5} fill="#ffffff" />
			<ellipse cx="100" cy={floor + 2} rx={Math.min(88, (width * scale) / 2 + 10)} ry="7" fill="#000000" opacity="0.18" />
			<g transform={`translate(${100 - (width * scale) / 2} 0) scale(${scale})`}>
				{ordered.map((item, index) => {
					const top = floor / scale - item.height;
					return (
						<g key={index} transform={`translate(${item.x} ${top})`}>
							{item.kind === "bucket"
								? <Bucket id={`${id}-b${index}`} accent={index % 2 ? "#2563eb" : "#e63946"} />
								: <Cup id={`${id}-c${index}`} color={cupColors[cupIndex++ % cupColors.length]} />}
						</g>
					);
				})}
			</g>
		</svg>
	);
}
