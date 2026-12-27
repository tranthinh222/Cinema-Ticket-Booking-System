// Movie catalog demo — supplied snapshot 2026-12-08 (Vietnam).
// Dates/statuses below document the source snapshot; seed() replaces them with demo dates.
// Language is original/likely audio language, inferred where not explicitly published.
// Missing optional metadata remains null. See movie_catalog_sources.md for caveats.
// Non-destructive: existing slugs are preserved; old demo records are NOT removed.
const genres = [
	{
		name: "Bí ẩn",
		slug: "bi-an",
	},
	{
		name: "Chính kịch",
		slug: "chinh-kich",
	},
	{
		name: "Gia đình",
		slug: "gia-dinh",
	},
	{
		name: "Giả tưởng",
		slug: "gia-tuong",
	},
	{
		name: "Giật gân",
		slug: "giat-gan",
	},
	{
		name: "Hài",
		slug: "hai",
	},
	{
		name: "Hành động",
		slug: "hanh-dong",
	},
	{
		name: "Hình sự",
		slug: "hinh-su",
	},
	{
		name: "Hoạt hình",
		slug: "hoat-hinh",
	},
	{
		name: "Khoa học viễn tưởng",
		slug: "khoa-hoc-vien-tuong",
	},
	{
		name: "Kinh dị",
		slug: "kinh-di",
	},
	{
		name: "Phiêu lưu",
		slug: "phieu-luu",
	},
	{
		name: "Tâm lý",
		slug: "tam-ly",
	},
	{
		name: "Thần thoại",
		slug: "than-thoai",
	},
	{
		name: "Tình cảm",
		slug: "tinh-cam",
	},
];

const movies = [
	// https://rapchieuphim.com/phim/hanh-trinh-bat-hao
	// Ngày 04/09 theo Moveek; Rạp Chiếu Phim ghi 01/09.
	{
		title: "Hành Trình Bất Hảo",
		slug: "hanh-trinh-bat-hao",
		description:
			"Một gia đình lên kế hoạch trả thù người đã gây ra cái chết của cô con gái út.",
		duration_minutes: 111,
		age_rating: "T18",
		release_date: "2026-09-04",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796721823/hanh-trinh-bat-hao.jpg",
		trailer_url: "https://www.youtube.com/embed/gRLEmFrvXVw",
		director: "Kim Mi-jo",
		cast_members:
			"Lee Jung-eun, Kong Hyo-jin (Gong Hyo-jin), Park So-dam, Lee Yeon, Byun Yo-han",
		language: "Tiếng Hàn",
	},
	// https://rapchieuphim.com/phim/mot-dem-duy-nhat
	{
		title: "Một Đêm Duy Nhất",
		slug: "mot-dem-duy-nhat",
		description:
			"Hai người độc thân tình cờ gặp nhau trong một đêm đặc biệt tại New York.",
		duration_minutes: 103,
		age_rating: "T18",
		release_date: "2026-09-04",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796722270/mot-dem-duy-nhat.jpg",
		trailer_url: "https://www.youtube.com/embed/wXw1DLvlO2Q",
		director: "Will Gluck",
		cast_members: "Monica Barbaro, Callum Turner, Maya Hawke",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/ma-tu
	{
		title: "Ma Tù",
		slug: "ma-tu",
		description:
			"Một thế lực siêu nhiên xuất hiện trong nhà tù và buộc các phạm nhân tìm cách sinh tồn.",
		duration_minutes: 104,
		age_rating: "T18",
		release_date: "2026-09-04",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796722325/ma-tu.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Joko Anwar",
		cast_members: "Abimana Aryasatya, Almanzo Konoralma, Aming Sugandhi",
		language: "Tiếng Indonesia",
	},
	// https://rapchieuphim.com/phim/hope-vung-tu-dia
	{
		title: "Hope Vùng Tử Địa",
		slug: "hope-vung-tu-dia",
		description:
			"Cảnh sát trưởng một làng hẻo lánh điều tra mối đe dọa bất thường gần khu phi quân sự.",
		duration_minutes: 157,
		age_rating: "T16",
		release_date: "2026-09-04",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796722395/hope-vung-tu-dia.jpg",
		trailer_url: "https://www.youtube.com/embed/_i6NAf1-Ssw",
		director: "Na Hong Jin",
		cast_members: "Hwang Jung-min, Zo In-sung, Hoyeon",
		language: "Tiếng Hàn",
	},
	// https://rapchieuphim.com/phim/co-thuat-hac-ngai
	// Ngày 10/09 theo chi tiết; Moveek ghi 11/09.
	{
		title: "Cổ Thuật Hắc Ngải",
		slug: "co-thuat-hac-ngai",
		description:
			"Nhóm sáng tạo nội dung về hiện tượng siêu nhiên vô tình đánh thức một lời nguyền.",
		duration_minutes: 86,
		age_rating: "T16",
		release_date: "2026-09-10",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796722469/co-thuat-hac-ngai.jpg",
		trailer_url: "https://www.youtube.com/embed/ZKJzMlVEgVU",
		director: "Pei Chiek Goh, Choon Lin Yong",
		cast_members: "Supassra Thanachat, Philip Keung, Bront Palarae",
		language: "Tiếng Thái và Tiếng Anh",
	},
	// https://www.galaxycine.vn/dat-ve/all-wishes-come-true/
	{
		title: "Bát Tiên! Truy Tìm Lưu Ly Đăng",
		slug: "bat-tien-truy-tim-luu-ly-dang",
		description:
			"Tám người phàm bị cuốn vào cuộc tranh đoạt bảo vật và vận mệnh tam giới.",
		duration_minutes: 144,
		age_rating: "K",
		release_date: "2026-09-11",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796722757/bat-tien-truy-tim-luu-ly-dang.webp",
		trailer_url:
			"https://www.youtube.com/embed/5N8jvHVtlko?si=n8Stu6ogfB4FLpvY",
		director: "Mưu Chính Dương",
		cast_members: "Chen Hao, Yuze Han, Yunqi Zhang",
		language: "Tiếng Trung",
	},
	// https://rapchieuphim.com/phim/bua-yeu-bi-mat-gia-toc
	{
		title: "Bùa Yêu: Bí Mật Gia Tộc",
		slug: "bua-yeu-bi-mat-gia-toc",
		description:
			"Những bí mật ma thuật và tình yêu tiếp tục đan xen trong câu chuyện của một gia tộc.",
		duration_minutes: 130,
		age_rating: "T13",
		release_date: "2026-09-11",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796722853/bua-yeu-bi-mat-gia-toc.jpg",
		trailer_url: "https://www.youtube.com/embed/TT7xIH_JNiI",
		director: "Susanne Bier",
		cast_members: "Nicole Kidman, Sandra Bullock, Joey King, Lee Pace",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/mai-no-mot-loi-tam-biet
	{
		title: "Mãi Nợ Một Lời Tạm Biệt",
		slug: "mai-no-mot-loi-tam-biet",
		description:
			"Daniel trở về với ký ức tuổi thơ để đối diện những tổn thương và mất mát trong gia đình.",
		duration_minutes: 120,
		age_rating: "K",
		release_date: "2026-09-11",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796722946/mai-no-mot-loi-tam-biet.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "J. Robert Schulz",
		cast_members:
			"Kiều Chinh, Daniel K. Winn, Nguyễn Vũ Uy Nhân, Samuel An, Lan Thy",
		language: "Tiếng Việt và Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/te-nhi-cai-menh
	{
		title: "Tế Nhi Cải Mệnh",
		slug: "te-nhi-cai-menh",
		description:
			"Một nghi lễ đổi vận kéo theo các hiện tượng đáng sợ và bí mật về sự hiến tế.",
		duration_minutes: 104,
		age_rating: "T18",
		release_date: "2026-09-18",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723048/te-nhi-cai-menh.jpg",
		trailer_url: "https://www.youtube.com/embed/kuIsfKAQmuY",
		director: "Khâu Hạo Châu",
		cast_members: "Tào Hữu Ninh, Thiên Tâm, Trang Khải Huân",
		language: "Tiếng Trung",
	},
	// https://rapchieuphim.com/phim/bong-ma-nha-hat
	{
		title: "Bóng Ma Nhà Hát",
		slug: "bong-ma-nha-hat",
		description:
			"Những người sống và các hồn ma cùng tìm cách cứu một nhà hát đang gặp khó khăn.",
		duration_minutes: 97,
		age_rating: "T16",
		release_date: "2026-09-18",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723102/bong-ma-nha-hat.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Lê Công Sơn",
		cast_members: "Trâm Anh, Quỳnh Lý, Phương Lan, Hứa Minh Đạt, Lâm Vĩ Dạ",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/vung-dat-quy-du
	{
		title: "Vùng Đất Quỷ Dữ 2026",
		slug: "vung-dat-quy-du-2026",
		description:
			"Một nhân viên vận chuyển vật tư y tế mắc kẹt trong đêm đầy hiểm nguy.",
		duration_minutes: 94,
		age_rating: "T18",
		release_date: "2026-09-18",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723159/vung-dat-quy-du-2026.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Zach Cregger",
		cast_members: "Austin Abrams",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/yeu-nhan-than-tham-ky-an-truong-an
	{
		title: "Yêu Nhân Thần Thám: Kỳ Án Trường An",
		slug: "yeu-nhan-than-tham-ky-an-truong-an",
		description:
			"Một thiếu niên và một yêu sói cùng điều tra vụ án tại kinh thành Trường An.",
		duration_minutes: 116,
		age_rating: "K",
		release_date: "2026-09-18",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723217/yeu-nhan-than-tham-ky-an-truong-an.jpg",
		trailer_url: "https://www.youtube.com/embed/8HoncogLGX8",
		director: "Trình Đằng",
		cast_members: null,
		language: "Tiếng Trung",
	},
	// https://rapchieuphim.com/phim/marnie-yeu-dau
	{
		title: "Marnie Yêu Dấu",
		slug: "marnie-yeu-dau",
		description:
			"Anna gặp cô bé Marnie tại một dinh thự ven biển và dần khám phá bí mật của người bạn mới.",
		duration_minutes: 103,
		age_rating: "K",
		release_date: "2026-09-18",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723376/marnie-yeu-dau.jpg",
		trailer_url: "https://www.youtube.com/embed/g3KES9FASh8",
		director: "Hiromasa Yonebayashi",
		cast_members:
			"Sara Takatsuki, Kasumi Arimura, Hana Sugisaki, Hitomi Kuroki",
		language: "Tiếng Nhật",
	},
	// https://rapchieuphim.com/phim/trai-buon-nguoi
	{
		title: "Trại Buôn Người",
		slug: "trai-buon-nguoi",
		description:
			"Những con người bị đẩy vào hoàn cảnh khắc nghiệt cố gắng tìm đường trở về tự do.",
		duration_minutes: 99,
		age_rating: "T18",
		release_date: "2026-09-25",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723476/trai-buon-nguoi.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Toni Dương Bảo Anh",
		cast_members:
			"Steven Nguyễn, Quách Ngọc Ngoan, Như Quỳnh, Tuyết Thu, Long Điền",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/ut-lan-2
	{
		title: "Út Lan 2",
		slug: "ut-lan-2",
		description:
			"Một làng ven sông đối diện hàng loạt cái chết bí ẩn và lời nguyền từ quá khứ.",
		duration_minutes: 107,
		age_rating: "T18",
		release_date: "2026-09-25",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723527/ut-lan-2.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Trần Trọng Dần",
		cast_members: "Phương Nam, Kiều Oanh, Kim Phương, Tạ Lâm, Ngọc Phước",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/than-su-chung-quy-linh-gioi-dai-chien
	{
		title: "Thần Sư Chung Quỳ: Linh Giới Đại Chiến",
		slug: "than-su-chung-quy-linh-gioi-dai-chien",
		description:
			"Một cô gái theo chân thợ săn yêu quái để ngăn thế lực đe dọa sự cân bằng hai cõi.",
		duration_minutes: 96,
		age_rating: "T13",
		release_date: "2026-10-02",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723582/than-su-chung-quy-linh-gioi-dai-chien.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Vương Vũ Hy, Hoàng Sơn Xuyên",
		cast_members: "Ba Hách, Hồ Lương Vĩ, Dư Hạo Uy",
		language: "Tiếng Trung",
	},
	// https://rapchieuphim.com/phim/scotty-giai-cuu-hoang-thuong
	{
		title: "Scotty: Giải Cứu Hoàng Thượng",
		slug: "scotty-giai-cuu-hoang-thuong",
		description:
			"Mèo hoang Scotty và mèo nhà Katie trở thành bạn đồng hành trong chuyến phiêu lưu bất ngờ.",
		duration_minutes: 80,
		age_rating: "P",
		release_date: "2026-10-02",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723636/scotty-giai-cuu-hoang-thuong.jpg",
		trailer_url: "https://www.youtube.com/embed/B6z2QdwrJ8A",
		director: "Mohammad Pirzadi",
		cast_members: "Dario Coates, Phil Cornwell, Adam Diggle",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/quyet-cua-anh-nay
	{
		title: "Quyết Cua Anh Này",
		slug: "quyet-cua-anh-nay",
		description:
			"Lucy phải tìm cách làm quen lại mỗi ngày với Henry, người không nhớ chuyện hôm trước.",
		duration_minutes: 115,
		age_rating: "T13",
		release_date: "2026-10-02",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723710/quyet-cua-anh-nay.jpg",
		trailer_url: "https://www.youtube.com/embed/XKdEiTx9W68",
		director: "Mez Tharatorn",
		cast_members:
			"Nadech Kugimiya, Minnie Nicha, Pa Kiat Kitcharoen, Ble Patumrach",
		language: "Tiếng Thái",
	},
	// https://rapchieuphim.com/phim/trai-tim-quai-thu
	{
		title: "Trái Tim Quái Thú",
		slug: "trai-tim-quai-thu",
		description:
			"Một người lính và chú chó đồng hành tìm cách sống sót giữa thiên nhiên Alaska sau tai nạn.",
		duration_minutes: 101,
		age_rating: "T13",
		release_date: "2026-10-02",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723774/trai-tim-quai-thu.jpg",
		trailer_url: "https://www.youtube.com/embed/_1F2MrfQLjo",
		director: "David Ayer",
		cast_members: "Brad Pitt, J.K. Simmons, Anna Lambe",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/an-mang-xem-hoan-hao
	// Thể loại Hài, Bí ẩn suy ra từ nội dung phim; trang chi tiết không liệt kê.
	{
		title: "Án Mạng Xém Hoàn Hảo",
		slug: "an-mang-xem-hoan-hao",
		description:
			"Một TikToker và một thám tử tư phải hợp sức minh oan khi bị cuốn vào vụ án tại phim trường.",
		duration_minutes: 124,
		age_rating: "T18",
		release_date: "2026-10-09",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723832/an-mang-xem-hoan-hao.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Đức Nguyễn",
		cast_members:
			"Anh Tú Atus, DJ Mie, Vũ Ngọc Anh, Huy Khánh, Long Đẹp Trai, Thùy Giang, Sỹ Toàn, Trịnh Tú Trung, Lương Gia Huy",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/quy-an-tang-4-ho-tinh
	{
		title: "Quỷ Ăn Tạng 4: Hổ Tinh",
		slug: "quy-an-tang-4-ho-tinh",
		description:
			"Yak cùng một trung sĩ đối đầu sinh vật nguy hiểm trong chuyến tìm người mất tích.",
		duration_minutes: 111,
		age_rating: "T18",
		release_date: "2026-10-09",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796723956/quy-an-tang-4-ho-tinh.jpg",
		trailer_url: "https://www.youtube.com/embed/0t29-MGiths",
		director: "Chalit Krileadmongkon, Thanadet Pradit, Narit Yuvaboon",
		cast_members: "Nadech Kugimiya, Bow Maylada, Bible Wichapas",
		language: "Tiếng Thái",
	},
	// https://rapchieuphim.com/phim/nguoi-me-khac
	{
		title: "Người Mẹ Khác",
		slug: "nguoi-me-khac",
		description:
			"Cô bé Bela bị ám ảnh bởi một thực thể có ngoại hình giống mẹ mình.",
		duration_minutes: 93,
		age_rating: "T18",
		release_date: "2026-10-09",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724011/nguoi-me-khac.jpg",
		trailer_url: "https://www.youtube.com/embed/8qy8tHRKQoA",
		director: "Rob Savage",
		cast_members:
			"Jessica Chastain, Jay Duplass, Arabella Olivia Clark, Dichen Lachman",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/chuyen-tinh-khau-vai
	{
		title: "Chuyện Tình Khau Vai",
		slug: "chuyen-tinh-khau-vai",
		description:
			"Mối tình của chàng Ba và nàng Út phải vượt qua định kiến và luật tục vùng cao.",
		duration_minutes: 116,
		age_rating: "K",
		release_date: "2026-10-16",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724060/chuyen-tinh-khau-vai.jpg",
		trailer_url: "https://www.youtube.com/embed/OUhdLx3XkpA",
		director: "Trần Chí Thành",
		cast_members: "Văn Nhi, Sỹ Hưng, Nguyệt Hằng, Hoàng Hải",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/verity-bi-mat-bi-chon-vui
	{
		title: "Verity: Bí Mật Bị Chôn Vùi",
		slug: "verity-bi-mat-bi-chon-vui",
		description:
			"Một nữ tác giả phát hiện những bí mật bất an khi nhận công việc viết thay cho nhà văn Verity.",
		duration_minutes: 117,
		age_rating: "T18",
		release_date: "2026-10-16",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724132/verity-bi-mat-bi-chon-vui.png",
		trailer_url: "https://www.youtube.com/embed/ngRz7p3elTk",
		director: "Michael Showalter",
		cast_members:
			"Anne Hathaway, Dakota Johnson, Josh Hartnett, Ismael Cruz Cordova",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/shaun-the-sheep-quai-la-ghe-nha
	{
		title: "Shaun The Sheep: Quái Lạ Ghé Nhà",
		slug: "shaun-the-sheep-quai-la-ghe-nha",
		description:
			"Đàn cừu lên đường tìm ông chủ mất tích sau một thí nghiệm kỳ quặc.",
		duration_minutes: 81,
		age_rating: "P",
		release_date: "2026-10-16",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724202/shaun-the-sheep-quai-la-ghe-nha.jpg",
		trailer_url: "https://www.youtube.com/embed/EDt39Xco_9A",
		director: "Steve Cox, Matthew Walker",
		cast_members: "Justin Fletcher, John Sparkes",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/street-fighter
	{
		title: "Street Fighter",
		slug: "street-fighter",
		description:
			"Ryu và Ken tái ngộ tại một giải đấu võ thuật ẩn chứa âm mưu nguy hiểm.",
		duration_minutes: 119,
		age_rating: "T16",
		release_date: "2026-10-16",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724343/street-fighter.jpg",
		trailer_url: "https://www.youtube.com/embed/ELBEZsjCGUg",
		director: "Kitao Sakurai",
		cast_members: "Mel Jarnson, Jason Momoa, Callina Liang",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/ca-voi-nuot-chung
	{
		title: "Cá Voi Nuốt Chửng",
		slug: "ca-voi-nuot-chung",
		description:
			"Một thợ lặn phải tìm đường sống sau khi bị cá voi nuốt chửng.",
		duration_minutes: 106,
		age_rating: "T13",
		release_date: "2026-10-16",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724401/ca-voi-nuot-chung.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Brian Duffield",
		cast_members: "Josh Brolin, Austin Abrams, Elisabeth Shue",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/coi-nguyen
	{
		title: "Cõi Nguyền",
		slug: "coi-nguyen",
		description:
			"Riko điều tra nguồn gốc lời nguyền khiến những người xung quanh lần lượt gặp nạn.",
		duration_minutes: 89,
		age_rating: "T18",
		release_date: "2026-10-23",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724445/coi-nguyen.jpg",
		trailer_url: "https://www.youtube.com/embed/W6K5bAkJlbk",
		director: "Kenichi Ugana",
		cast_members: "Yukino Kaizu, Yu Teng Yang, Mimi Shao",
		language: "Tiếng Nhật",
	},
	// https://rapchieuphim.com/phim/gia-dinh-x-diep-vien-ma-trang
	// Ngày chiếu lại lấy từ lịch tháng 10; trang chi tiết ghi ngày phát hành gốc 10/02/2024.
	{
		title: "Gia Đình x Điệp Viên Mã: Trắng",
		slug: "gia-dinh-x-diep-vien-ma-trang",
		description:
			"Gia đình Forger bất ngờ vướng vào một bí mật trong chuyến du lịch. Suất chiếu lại năm 2026.",
		duration_minutes: 110,
		age_rating: "P",
		release_date: "2026-10-23",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724556/gia-dinh-x-diep-vien-ma-trang.jpg",
		trailer_url: "https://www.youtube.com/embed/HPMXUlt97V0",
		director: "Takashi Katagiri",
		cast_members:
			"Takuya Eguchi, Atsumi Tanezaki, Saori Hayami, Kenichiro Matsuda",
		language: "Tiếng Nhật",
	},
	// https://rapchieuphim.com/phim/khi-than-chet-do-chuong
	{
		title: "Khi Thần Chết Đổ Chuông",
		slug: "khi-than-chet-do-chuong",
		description:
			"Danto trở về quê nhà và tìm cách ngăn linh hồn nguy hiểm liên quan đến chiếc chuông thiêng.",
		duration_minutes: 86,
		age_rating: "T18",
		release_date: "2026-11-06",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724609/khi-than-chet-do-chuong.jpg",
		trailer_url: "https://www.youtube.com/embed/eJZOJVGaXKQ",
		director: "Jay Sukmo",
		cast_members: "Bhisma Mulia, Ratu Sofya, Givina, Shaloom Razade",
		language: "Tiếng Indonesia",
	},
	// https://rapchieuphim.com/phim/chang-meo-mang-mu
	{
		title: "Chàng Mèo Mang Mũ",
		slug: "chang-meo-mang-mu",
		description:
			"Cuộc phiêu lưu của chú mèo kỳ lạ lấy cảm hứng từ tác phẩm của Dr. Seuss.",
		duration_minutes: 107,
		age_rating: "P",
		release_date: "2026-11-06",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724666/chang-meo-mang-mu.jpg",
		trailer_url: "https://www.youtube.com/embed/SBkTtFz7v8E",
		director: "Alessandro Carloni, Erica Rivinoja",
		cast_members: "Giancarlo Esposito, Matt Berry, America Ferrera",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/godzilla-tru-khong
	{
		title: "Godzilla Trừ Không",
		slug: "godzilla-tru-khong",
		description:
			"Nhật Bản đang hồi phục sau chiến tranh lại phải đối diện mối đe dọa khổng lồ.",
		duration_minutes: 135,
		age_rating: "T16",
		release_date: "2026-11-06",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724719/godzilla-tru-khong.jpg",
		trailer_url: "https://www.youtube.com/embed/-HhqsE1gK38",
		director: "Takashi Yamazaki",
		cast_members:
			"Ryunosuke Kamiki, Minami Hamabe, Min Tanaka, Hidetaka Yoshioka",
		language: "Tiếng Nhật",
	},
	// https://rapchieuphim.com/phim/thien-duong-tam-toi
	{
		title: "Thiên Đường Tăm Tối",
		slug: "thien-duong-tam-toi",
		description:
			"Người mẹ có con mất tích giằng co giữa hiện thực và phiên bản ảo của con trai.",
		duration_minutes: 100,
		age_rating: "T18",
		release_date: "2026-11-06",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724774/thien-duong-tam-toi.jpg",
		trailer_url: "https://www.youtube.com/embed/58TmZFpJcwA",
		director: "Yeon Sang-ho",
		cast_members: "Kim Hyun-joo, Bae Hyeon-seong",
		language: "Tiếng Hàn",
	},
	// https://rapchieuphim.com/phim/bo-sua-bay
	{
		title: "Bò Sữa Bay",
		slug: "bo-sua-bay",
		description:
			"Nhóm công nhân tìm cách đánh cắp công thức sữa đặc biệt tại một trang trại.",
		duration_minutes: 108,
		age_rating: "T18",
		release_date: "2026-11-06",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724818/bo-sua-bay.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Nguyễn Phạm Thành Đạt",
		cast_members:
			"Nguyễn Hùng, Võ Điền Gia Huy, Ngọc Xuân, Tiểu Vy, Lãnh Thanh",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/ngay-con-con-me
	{
		title: "Ngày Con Còn Mẹ",
		slug: "ngay-con-con-me",
		description:
			"Mây phải nhìn lại những hiểu lầm và khoảng cách lâu năm với mẹ sau một biến cố.",
		duration_minutes: 107,
		age_rating: "T16",
		release_date: "2026-11-11",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724867/ngay-con-con-me.jpg",
		trailer_url: "https://www.youtube.com/embed/c4zgZ2s5N_Y",
		director: "Vũ Ngọc Đãng",
		cast_members: "Hồng Đào, Phương Anh Đào, Marando, Nguyên Thảo, Huy Anh",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/ke-hoi-sinh
	{
		title: "Kẻ Hồi Sinh",
		slug: "ke-hoi-sinh",
		description:
			"Một người sở hữu khả năng hồi sinh sau 72 giờ bước vào cuộc đối đầu đầy hiểm nguy.",
		duration_minutes: 101,
		age_rating: "T16",
		release_date: "2026-11-13",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724921/ke-hoi-sinh.jpg",
		trailer_url: "https://www.youtube.com/embed/t33Uj0sXiSA",
		director: "Jong-Yeol Baek",
		cast_members: "Koo Kyo-hwan, Shin Seung-ho, Kang Ki-young",
		language: "Tiếng Hàn",
	},
	// https://rapchieuphim.com/phim/phim-dien-anh-tham-tu-sieu-mong-ngoi-sao-va-mat-trang
	{
		title: "Thám Tử Siêu Mông: Ngôi Sao Và Mặt Trăng",
		slug: "tham-tu-sieu-mong-ngoi-sao-va-mat-trang",
		description:
			"Thám tử Butt thâm nhập cuộc thi thần tượng để điều tra một tổ chức bí ẩn.",
		duration_minutes: 77,
		age_rating: "P",
		release_date: "2026-11-13",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796724985/tham-tu-sieu-mong-ngoi-sao-va-mat-trang.jpg",
		trailer_url: "https://www.youtube.com/embed/VQHhGUTvVcc",
		director: "Shibata Hiroki",
		cast_members:
			"Sanpei Yuko, Saito Ayaka, Sakurai Takahiro, Koyasu Takehito",
		language: "Tiếng Nhật",
	},
	// https://rapchieuphim.com/phim/thong-long-ma-quy-cai-doi-mang
	{
		title: "Thòng Lọng Ma: Quỷ Cái Đòi Mạng",
		slug: "thong-long-ma-quy-cai-doi-mang",
		description:
			"Một nghi lễ bị phát trực tiếp khiến lời nguyền lan từ Indonesia tới Đài Loan.",
		duration_minutes: 105,
		age_rating: "T18",
		release_date: "2026-11-13",
		status: "ended",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725039/thong-long-ma-quy-cai-doi-mang.jpg",
		trailer_url: "https://www.youtube.com/embed/wQvd1_T5Bkk",
		director: "Shih-Han Liao",
		cast_members: "Kang-sheng Lee, Andovi Da Lopez, Wilson Hsu",
		language: "Tiếng Trung",
	},
	// https://rapchieuphim.com/phim/kien-le-phieu-luu-ke
	{
		title: "Kiến Lé Phiêu Lưu Ké",
		slug: "kien-le-phieu-luu-ke",
		description:
			"Hai chú kiến vụng về lên đường tìm nguồn nước cứu cộng đồng côn trùng.",
		duration_minutes: 77,
		age_rating: "P",
		release_date: "2026-11-20",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725185/kien-le-phieu-luu-ke.jpg",
		trailer_url: "https://www.youtube.com/embed/wQvd1_T5Bkk",
		director: "Sean Heuston",
		cast_members: null,
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/ma-mut-con-vuot-ky-bang-ha
	// Ngày 20/11 theo lịch Rạp Chiếu Phim và Moveek; VNPAY ghi 16/11.
	{
		title: "Ma Mút Con Vượt Kỷ Băng Hà",
		slug: "ma-mut-con-vuot-ky-bang-ha",
		description:
			"Chú ma mút nhỏ Fluffy cùng người bạn chim biển đi tìm gia đình đã thất lạc.",
		duration_minutes: 73,
		age_rating: "P",
		release_date: "2026-11-20",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725315/ma-mut-con-vuot-ky-bang-ha.jpg",
		trailer_url: "https://www.youtube.com/embed/Z1sxl9wKVUA",
		director: "Alexander Voytinskiy",
		cast_members: null,
		language: "Tiếng Việt (lồng tiếng)",
	},
	// https://www.galaxycine.vn/dat-ve/trai-giam-hanh-phuc/
	// 20/11 là khởi chiếu chính thức; Galaxy ghi ngày chiếu sớm 18/11.
	{
		title: "Trại Giam Hạnh Phúc",
		slug: "trai-giam-hanh-phuc",
		description:
			"Một giáo viên vào tù tìm cách lan tỏa sự đồng cảm và thay đổi cuộc sống của những người xung quanh.",
		duration_minutes: 127,
		age_rating: "T16",
		release_date: "2026-11-20",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725569/trai-giam-hanh-phuc.webp",
		trailer_url:
			"https://www.youtube.com/embed/IyalwN8UTQM?si=MDHy8tz6g39iAosg",
		director: "Nhật Trung (Trung Lùn)",
		cast_members:
			"Tuấn Trần, Ma Ran Đô, Lương Thế Thành, Tiến Luật, Hoàng Phi",
		language: "Tiếng Việt",
	},
	// https://www.galaxycine.vn/dat-ve/me-min/
	// 112 phút và 02/12 theo Galaxy; Moveek ghi 113 phút.
	{
		title: "Mẹ Mìn: Giao Kèo Với Quỷ",
		slug: "me-min-giao-keo-voi-quy",
		description:
			"Một người phụ nữ có khả năng ban điều ước nhưng mỗi điều ước đều đi kèm cái giá phải trả.",
		duration_minutes: 112,
		age_rating: "T18",
		release_date: "2026-12-02",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725670/me-min-giao-keo-voi-quy.webp",
		trailer_url:
			"https://www.youtube.com/embed/hM3DhsJ3iWo?si=fmuKJ1dreWxVs4gg",
		director: "Jack Carry On",
		cast_members: "Minh Hằng, Nhật Kim Anh, Khương Lê, Rima Thanh Vy",
		language: "Tiếng Việt",
	},
	// https://www.galaxycine.vn/dat-ve/bat-ca-ba-tay/
	// Ngày phát hành chính thức 04/12; Galaxy ghi ngày chiếu sớm 03/12. Thời lượng 119 theo Galaxy.
	{
		title: "Bắt Cá Ba Tay",
		slug: "bat-ca-ba-tay",
		description:
			"Yên gặp lại ba người yêu cũ cùng lúc và phải đối mặt những tình huống tình cảm chồng chéo.",
		duration_minutes: 119,
		age_rating: "T16",
		release_date: "2026-12-04",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725728/bat-ca-ba-tay.webp",
		trailer_url:
			"https://www.youtube.com/embed/AAScHmdvemE?si=NY32QYtE12cWErY3",
		director: "Như Trang",
		cast_members: "Thúy Ngân, Steven Nguyễn, Ngô Kiến Huy, Otis",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/tuy-dao-doc-hanh
	{
		title: "Túy Đao Độc Hành",
		slug: "tuy-dao-doc-hanh",
		description:
			"Một kiếm khách cô độc đến thị trấn sa mạc và bị cuốn vào cuộc đối đầu giữa các thế lực.",
		duration_minutes: 92,
		age_rating: "T18",
		release_date: "2026-12-04",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725796/tuy-dao-doc-hanh.jpg",
		trailer_url: "https://www.youtube.com/embed/h7RzNcGgDvg",
		director: "Bingyuan Li",
		cast_members: "Bingyuan Li, Yiran Sun",
		language: "Tiếng Trung",
	},
	// https://www.bhdstar.vn/phim/soi-chi-do
	// 125 phút theo BHD/Beta, Moveek ghi 124.
	{
		title: "Con Mắt Thứ Ba",
		slug: "con-mat-thu-ba",
		description:
			"Người dẫn podcast tâm linh phát hiện những câu chuyện của mình có liên hệ với một kẻ cuồng tín.",
		duration_minutes: 125,
		age_rating: "T18",
		release_date: "2026-12-04",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725867/con-mat-thu-ba.jpg",
		trailer_url:
			"https://www.youtube.com/embed/0Vc4mWQ6tcY?si=me1ChwpbWLtUEzM0",
		director: "Hàm Trần",
		cast_members:
			"Quang Tuấn, Trần Nghĩa, Ngọc Phước, Đoàn Minh Anh, Ba Tây, Loube Nguyễn",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/wildwood-loi-tien-tri-cua-khu-rung
	{
		title: "Wildwood: Lời Tiên Tri Của Khu Rừng",
		slug: "wildwood-loi-tien-tri-cua-khu-rung",
		description:
			"Prue và Curtis đi vào khu rừng phép thuật để giải cứu em trai bị bắt cóc.",
		duration_minutes: 130,
		age_rating: "T13",
		release_date: "2026-12-04",
		status: "now_showing",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725935/wildwood-loi-tien-tri-cua-khu-rung.jpg",
		trailer_url: "https://www.youtube.com/embed/lWmsmtTJdls",
		director: "Travis Knight",
		cast_members:
			"Peyton Elizabeth Lee, Jacob Tremblay, Carey Mulligan, Mahershala Ali, Angela Bassett",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/phi-vu-bong-tuyet-vang
	{
		title: "Phi Vụ Bông Tuyết Vàng",
		slug: "phi-vu-bong-tuyet-vang",
		description:
			"Gia đình một doanh nhân bị cuốn vào vụ cướp trên du thuyền trong đêm Giáng sinh.",
		duration_minutes: 85,
		age_rating: "T16",
		release_date: "2026-12-11",
		status: "coming_soon",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796725986/phi-vu-bong-tuyet-vang.jpg",
		trailer_url: "https://www.youtube.com/embed/w9fAVxlWVR0",
		director: "Dương Khắc Linh, Phạm Hồ Sơn",
		cast_members:
			"Steven Nguyễn, Vân Trang, Peter Phạm, Kim Xuân, Đình Khang",
		language: "Tiếng Việt",
	},
	// https://rapchieuphim.com/phim/pororo-giai-cuu-lau-dai-banh-keo
	{
		title: "Pororo: Giải Cứu Lâu Đài Bánh Kẹo",
		slug: "pororo-giai-cuu-lau-dai-banh-keo",
		description:
			"Pororo và các bạn tìm cách cứu ông già Noel và vương quốc bánh kẹo.",
		duration_minutes: 67,
		age_rating: "P",
		release_date: "2026-12-11",
		status: "coming_soon",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796726032/pororo-giai-cuu-lau-dai-banh-keo.jpg",
		trailer_url: "https://www.youtube.com/embed/fU7_BaAfUYw",
		director: "Chun Yoo Rim",
		cast_members: null,
		language: "Tiếng Hàn",
	},
	// https://rapchieuphim.com/phim/khoi-nguyen-giang-sinh
	{
		title: "Khởi Nguyên Giáng Sinh",
		slug: "khoi-nguyen-giang-sinh",
		description:
			"Maria và Giuse vượt qua hiểm nguy để bảo vệ hài nhi trước cuộc truy đuổi của vua Herod.",
		duration_minutes: 115,
		age_rating: "T16",
		release_date: "2026-12-11",
		status: "coming_soon",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796726089/khoi-nguyen-giang-sinh.jpg",
		trailer_url: "https://www.youtube.com/embed/hnv8U5-hkXg",
		director: "Alejandro Monteverde",
		cast_members: "Deva Cassel, Sam Worthington, Ben Mendelsohn",
		language: "Tiếng Anh",
	},
	// https://rapchieuphim.com/phim/uranus-2324-phien-ban-dac-biet
	{
		title: "Uranus 2324 - Phiên Bản Đặc Biệt",
		slug: "uranus-2324-phien-ban-dac-biet",
		description:
			"Hai người bạn bị chia cách gặp lại nhau qua những thực tại song song.",
		duration_minutes: 147,
		age_rating: "T18",
		release_date: "2026-12-11",
		status: "coming_soon",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796726148/uranus-2324-phien-ban-dac-biet.jpg",
		trailer_url:
			"https://www.youtube.com/embed/VSyvZWk8pmU?si=EFs_6L6o8LIMS-ib",
		director: "James Thanadol Nualsuth",
		cast_members: "Sarocha Chankimha, Rebecca Patricia Armstrong",
		language: "Tiếng Thái",
	},
	// https://rapchieuphim.com/phim/dune-hanh-tinh-cat-phan-3
	// Ngày 18/12 theo Moveek; trang chi tiết ghi 15/12. Thời lượng, nhãn tuổi theo nguồn hiện có, có thể thay đổi trước ngày phát hành.
	{
		title: "Dune: Hành Tinh Cát - Phần Ba",
		slug: "dune-hanh-tinh-cat-phan-ba",
		description:
			"Phần tiếp theo của hành trình Paul Atreides dựa trên tiểu thuyết Dune Messiah.",
		duration_minutes: 150,
		age_rating: "T16",
		release_date: "2026-12-18",
		status: "coming_soon",
		poster_url:
			"https://res.cloudinary.com/egpnareo/image/upload/v1796726271/dune-hanh-tinh-cat-phan-ba.jpg",
		trailer_url: "https://www.youtube.com/embed/JPZ2R6JRuTY",
		director: "Denis Villeneuve",
		cast_members:
			"Timothée Chalamet, Zendaya, Jason Momoa, Florence Pugh, Rebecca Ferguson, Anya Taylor-Joy, Robert Pattinson",
		language: "Tiếng Anh",
	},
];

const movieGenreSlugs = [
	["hanh-trinh-bat-hao", "chinh-kich"],
	["hanh-trinh-bat-hao", "bi-an"],
	["hanh-trinh-bat-hao", "hinh-su"],
	["hanh-trinh-bat-hao", "giat-gan"],
	["mot-dem-duy-nhat", "hai"],
	["mot-dem-duy-nhat", "tinh-cam"],
	["ma-tu", "kinh-di"],
	["hope-vung-tu-dia", "hanh-dong"],
	["hope-vung-tu-dia", "gia-tuong"],
	["hope-vung-tu-dia", "giat-gan"],
	["co-thuat-hac-ngai", "kinh-di"],
	["bat-tien-truy-tim-luu-ly-dang", "hoat-hinh"],
	["bat-tien-truy-tim-luu-ly-dang", "gia-tuong"],
	["bua-yeu-bi-mat-gia-toc", "tinh-cam"],
	["bua-yeu-bi-mat-gia-toc", "than-thoai"],
	["mai-no-mot-loi-tam-biet", "tam-ly"],
	["mai-no-mot-loi-tam-biet", "gia-dinh"],
	["te-nhi-cai-menh", "kinh-di"],
	["bong-ma-nha-hat", "hai"],
	["bong-ma-nha-hat", "kinh-di"],
	["vung-dat-quy-du-2026", "kinh-di"],
	["yeu-nhan-than-tham-ky-an-truong-an", "hoat-hinh"],
	["marnie-yeu-dau", "hoat-hinh"],
	["trai-buon-nguoi", "hanh-dong"],
	["ut-lan-2", "kinh-di"],
	["than-su-chung-quy-linh-gioi-dai-chien", "hoat-hinh"],
	["scotty-giai-cuu-hoang-thuong", "hoat-hinh"],
	["scotty-giai-cuu-hoang-thuong", "gia-dinh"],
	["scotty-giai-cuu-hoang-thuong", "phieu-luu"],
	["quyet-cua-anh-nay", "tinh-cam"],
	["quyet-cua-anh-nay", "hai"],
	["trai-tim-quai-thu", "hanh-dong"],
	["an-mang-xem-hoan-hao", "hai"],
	["an-mang-xem-hoan-hao", "bi-an"],
	["quy-an-tang-4-ho-tinh", "hanh-dong"],
	["quy-an-tang-4-ho-tinh", "hai"],
	["quy-an-tang-4-ho-tinh", "kinh-di"],
	["nguoi-me-khac", "kinh-di"],
	["chuyen-tinh-khau-vai", "tinh-cam"],
	["chuyen-tinh-khau-vai", "tam-ly"],
	["verity-bi-mat-bi-chon-vui", "tam-ly"],
	["verity-bi-mat-bi-chon-vui", "giat-gan"],
	["shaun-the-sheep-quai-la-ghe-nha", "hoat-hinh"],
	["street-fighter", "hanh-dong"],
	["ca-voi-nuot-chung", "giat-gan"],
	["ca-voi-nuot-chung", "kinh-di"],
	["coi-nguyen", "kinh-di"],
	["gia-dinh-x-diep-vien-ma-trang", "hoat-hinh"],
	["gia-dinh-x-diep-vien-ma-trang", "hanh-dong"],
	["khi-than-chet-do-chuong", "kinh-di"],
	["chang-meo-mang-mu", "hoat-hinh"],
	["chang-meo-mang-mu", "hai"],
	["chang-meo-mang-mu", "gia-dinh"],
	["chang-meo-mang-mu", "phieu-luu"],
	["godzilla-tru-khong", "hanh-dong"],
	["thien-duong-tam-toi", "tam-ly"],
	["thien-duong-tam-toi", "giat-gan"],
	["bo-sua-bay", "hanh-dong"],
	["bo-sua-bay", "hai"],
	["bo-sua-bay", "tam-ly"],
	["ngay-con-con-me", "tam-ly"],
	["ngay-con-con-me", "gia-dinh"],
	["ke-hoi-sinh", "hanh-dong"],
	["tham-tu-sieu-mong-ngoi-sao-va-mat-trang", "hoat-hinh"],
	["thong-long-ma-quy-cai-doi-mang", "kinh-di"],
	["kien-le-phieu-luu-ke", "hoat-hinh"],
	["kien-le-phieu-luu-ke", "hai"],
	["ma-mut-con-vuot-ky-bang-ha", "hoat-hinh"],
	["trai-giam-hanh-phuc", "hai"],
	["trai-giam-hanh-phuc", "tinh-cam"],
	["trai-giam-hanh-phuc", "gia-dinh"],
	["me-min-giao-keo-voi-quy", "giat-gan"],
	["me-min-giao-keo-voi-quy", "tam-ly"],
	["bat-ca-ba-tay", "tinh-cam"],
	["bat-ca-ba-tay", "hai"],
	["tuy-dao-doc-hanh", "hanh-dong"],
	["con-mat-thu-ba", "kinh-di"],
	["wildwood-loi-tien-tri-cua-khu-rung", "hoat-hinh"],
	["wildwood-loi-tien-tri-cua-khu-rung", "phieu-luu"],
	["wildwood-loi-tien-tri-cua-khu-rung", "than-thoai"],
	["phi-vu-bong-tuyet-vang", "hanh-dong"],
	["phi-vu-bong-tuyet-vang", "hai"],
	["pororo-giai-cuu-lau-dai-banh-keo", "hoat-hinh"],
	["pororo-giai-cuu-lau-dai-banh-keo", "phieu-luu"],
	["khoi-nguyen-giang-sinh", "giat-gan"],
	["uranus-2324-phien-ban-dac-biet", "tinh-cam"],
	["uranus-2324-phien-ban-dac-biet", "tam-ly"],
	["uranus-2324-phien-ban-dac-biet", "khoa-hoc-vien-tuong"],
	["dune-hanh-tinh-cat-phan-ba", "hanh-dong"],
	["dune-hanh-tinh-cat-phan-ba", "khoa-hoc-vien-tuong"],
];

export async function seed(knex) {
	// Demo dates, not theatrical release dates: keep three equally sized groups
	// around the day a fresh database is seeded (Asia/Ho_Chi_Minh).
	const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
	const groupSize = Math.ceil(movies.length / 3);
	const demoMovies = movies.map((movie, index) => {
		const group = Math.floor(index / groupSize);
		const position = index % groupSize;
		const offsets = [-45 + position, -7 + Math.floor(position / 3), 7 + Math.floor(position / 3)];
		const date = new Date(`${today}T00:00:00Z`);
		date.setUTCDate(date.getUTCDate() + offsets[group]);
		return { ...movie, status: ["ended", "now_showing", "coming_soon"][group], release_date: date.toISOString().slice(0, 10) };
	});
	await knex.transaction(async (trx) => {
		await trx("genres").insert(genres).onConflict("slug").ignore();
		await trx("movies").insert(demoMovies).onConflict("slug").ignore();

		const seededGenres = await trx("genres")
			.whereIn(
				"slug",
				genres.map(({ slug }) => slug),
			)
			.select("id", "slug");
		const seededMovies = await trx("movies")
			.whereIn(
				"slug",
				movies.map(({ slug }) => slug),
			)
			.select("id", "slug");
		const genreIds = new Map(
			seededGenres.map(({ id, slug }) => [slug, id]),
		);
		const movieIds = new Map(
			seededMovies.map(({ id, slug }) => [slug, id]),
		);

		const movieGenres = movieGenreSlugs.map(([movieSlug, genreSlug]) => ({
			movie_id: movieIds.get(movieSlug),
			genre_id: genreIds.get(genreSlug),
		}));
		await trx("movie_genres")
			.insert(movieGenres)
			.onConflict(["movie_id", "genre_id"])
			.ignore();
	});
}
