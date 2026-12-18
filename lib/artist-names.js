// Well-known artists whose names in different scripts can't be matched by spelling alone (stage names,
// not transliterations). Each group is one artist. Used only to compare names; add your own with "merge artists".
(function (root) {
  const GROUPS = [
    ['蘇打綠', 'sodagreen', 'Soda Green'], ['五月天', 'Mayday'], ['告五人', 'Accusefive'],
    ['陳奕迅', 'Eason Chan'], ['周杰倫', 'Jay Chou'], ['林俊傑', 'JJ Lin'], ['鄧紫棋', 'G.E.M.', 'GEM'],
    ['田馥甄', 'Hebe Tien'], ['蔡依林', 'Jolin Tsai'], ['張惠妹', 'A-Mei', 'aMEI'], ['孫燕姿', 'Stefanie Sun'],
    ['王力宏', 'Leehom Wang'], ['蕭敬騰', 'Jam Hsiao'], ['梁靜茹', 'Fish Leong'], ['盧廣仲', 'Crowd Lu'],
    ['薛之謙', 'Joker Xue'], ['陳綺貞', 'Cheer Chen'], ['蔡健雅', 'Tanya Chua'], ['莫文蔚', 'Karen Mok'],
    ['梁詠琪', 'Gigi Leung'], ['楊丞琳', 'Rainie Yang'], ['李克勤', 'Hacken Lee'], ['楊千嬅', 'Miriam Yeung'],
    ['王菲', 'Faye Wong'], ['齊秦', 'Chyi Chin'], ['歐陽娜娜', 'Nana Ou-Yang'], ['周華健', 'Wakin Chau'],
    ['張學友', 'Jacky Cheung'], ['劉德華', 'Andy Lau'], ['張國榮', 'Leslie Cheung'], ['鄧麗君', 'Teresa Teng'],
    ['蕭亞軒', 'Elva Hsiao'], ['林宥嘉', 'Yoga Lin'], ['韋禮安', 'Weibird Wei'], ['周興哲', 'Eric Chou'],
    ['許茹芸', 'Valen Hsu'], ['辛曉琪', 'Winnie Hsin'], ['魏如萱', 'Waa Wei'], ['楊宗緯', 'Aska Yang'],
    ['光良', 'Michael Wong'], ['品冠', 'Victor Wong'], ['陶喆', 'David Tao'], ['方大同', 'Khalil Fong'],
    ['張靚穎', 'Jane Zhang'], ['李宇春', 'Chris Lee'], ['郭靜', 'Claire Kuo'], ['戴佩妮', 'Penny Tai'],
    ['徐佳瑩', 'LaLa Hsu'], ['艾怡良', 'Eve Ai'], ['許美靜', 'Mavis Hee'], ['羅志祥', 'Show Lo'],
    ['林憶蓮', 'Sandy Lam'], ['鄭秀文', 'Sammi Cheng'], ['容祖兒', 'Joey Yung'], ['謝霆鋒', 'Nicholas Tse'],
    ['周柏豪', 'Pakho Chau'], ['張敬軒', 'Hins Cheung'], ['陳慧嫻', 'Priscilla Chan'], ['梅艷芳', 'Anita Mui'],
    ['伍佰', 'Wu Bai'], ['蘇慧倫', 'Tarcy Su'], ['范曉萱', 'Mavis Fan'], ['羅大佑', 'Lo Ta-yu'],
    ['李宗盛', 'Jonathan Lee'], ['張信哲', 'Jeff Chang'], ['側田', 'Justin Lo'], ['古巨基', 'Leo Ku'],
    ['방탄소년단', 'BTS', 'Bangtan Boys'], ['블랙핑크', 'BLACKPINK'], ['아이유', 'IU'], ['뉴진스', 'NewJeans'],
    ['세븐틴', 'SEVENTEEN'], ['스트레이 키즈', 'Stray Kids'], ['에스파', 'aespa'], ['태연', 'Taeyeon'],
    ['米津玄師', 'Kenshi Yonezu'], ['宇多田ヒカル', 'Utada Hikaru'], ['あいみょん', 'Aimyon'], ['星野源', 'Gen Hoshino'],
    ['藤井風', 'Fujii Kaze'], ['サカナクション', 'Sakanaction'], ['久石譲', 'Joe Hisaishi'], ['坂本龍一', 'Ryuichi Sakamoto'],
    ['Земфира', 'Zemfira'], ['Кино', 'Kino'], ['أم كلثوم', 'Umm Kulthum'], ['فيروز', 'Fairuz'],
    ['譚詠麟', 'Alan Tam'], ['許冠傑', 'Sam Hui'], ['林子祥', 'George Lam'], ['毛不易', 'Mao Buyi'],
  ];
  const api = { GROUPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ArtistNames = api;
})(typeof window !== 'undefined' ? window : globalThis);
