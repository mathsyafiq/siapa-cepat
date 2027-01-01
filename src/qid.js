// Kod pendek bagi setiap soalan, untuk ingat soalan mana yang dah keluar.
function qid(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h.toString(36); }
