// Reads "hai nước", "2 bắp", "lớn"… from a combo's name and description to decide what to draw.
export function comboContents(text = "") {
	const value = text.toLocaleLowerCase("vi");
	const count = (word) => {
		if (!value.includes(word)) return 0;
		if (new RegExp(`(hai|2|đôi)\\s+(ly\\s+|chai\\s+|hộp\\s+)?${word}`).test(value)) return 2;
		if (new RegExp(`(ba|3)\\s+(ly\\s+|chai\\s+|hộp\\s+)?${word}`).test(value)) return 3;
		return 1;
	};
	const cups = count("nước");
	const buckets = count("bắp");
	return { cups, buckets: buckets || (cups ? 0 : 1), large: value.includes("lớn") || value.includes("gia đình") };
}
