// Camerele casei de 140 mp: numele și suprafețele din planșele A03 și A04, dreptunghiurile în metri pe plan (x spre dreapta, z spre stradă).
const E = 3.15;
export const CASA = { nume: 'Casa de 140 mp' };
// dr = [x0, x1, z0, z1]; poz = unde ajungi; priv = spre ce te uiți; eticheta = locul numelui pe plan
export const CAMERE = [
  { id: 'living', nume: 'Living și dining', mp: '28,55 mp', grup: 'living', dr: [[1.9, 9.25, .2, 4.35]], poz: [6.35, 3.7], priv: [2.9, 1.2] },
  { id: 'bucatarie', nume: 'Bucătărie', mp: '12,55 mp', grup: 'bucatarie', dr: [[6.28, 9.25, 4.45, 9.4]], poz: [8.1, 5.3], priv: [7.05, 8.6] },
  { id: 'scara', nume: 'Scara', mp: '', grup: 'scara', dr: [[.3, 4.62, 4.5, 5.52], [.3, 2.3, 5.5, 6.55]], poz: [4.9, 5.05], priv: [1.5, 5.05], faraPlan: 1, faraEticheta: 1 },
  { id: 'hol', nume: 'Hol și scări', scurt: 'Hol', mp: '4,15 mp', grup: 'hol', dr: [[4.6, 6.28, 4.35, 6.75]], poz: [5.75, 6.3], priv: [3.4, 4.9] },
  { id: 'vestibul', nume: 'Vestibul', mp: '5,00 mp', grup: 'hol', dr: [[4.0, 6.28, 6.75, 9.55]], poz: [5.1, 9.0], priv: [5.35, 4.6] },
  { id: 'dormitor_p', nume: 'Dormitor', mp: '13,30 mp', grup: 'dormitor_p', dr: [[.2, 4.0, 6.65, 10.7]], poz: [2.95, 9.85], priv: [1.2, 7.0] },
  { id: 'baie_p', nume: 'Baie', mp: '6,75 mp', grup: 'baie_p', dr: [[.2, 4.6, 5.52, 6.62], [.2, 1.4, 4.5, 5.6]], poz: [3.9, 6.05], priv: [.6, 5.8], y: -.15 },
  { id: 'terasa', nume: 'Terasă acoperită', mp: '32,85 mp', grup: 'terasa', dr: [[1.75, 10.75, -3.8, .2]], poz: [7.9, -3.1], priv: [2.8, -.8], afara: 1 },
  { id: 'intrare', nume: 'Terasa de la intrare', scurt: 'Intrare', mp: '2,15 mp', grup: 'ext', dr: [[4.2, 7.15, 9.55, 10.95]], poz: [5.3, 14.2], priv: [5.0, 8.5], afara: 1, faraEticheta: 1 },
  { id: 'curte', nume: 'Curtea', mp: '', grup: 'curte', dr: [[0, 0, 0, 0]], poz: [13.2, 13.4], priv: [5.2, 6], afara: 1, faraPlan: 1, faraEticheta: 1 },
  { id: 'dormitor_3', nume: 'Dormitor mare', mp: '18,40 mp', grup: 'dormitor_3', et: 1, dr: [[1.82, 6.88, 6.62, 10.7]], poz: [6.2, 9.6], priv: [2.8, 7.4], eticheta: [2.6, 6.88, 6.62, 10.7] },
  { id: 'dressing', nume: 'Dressing', mp: '5,25 mp', grup: 'dressing', et: 1, dr: [[.2, 1.82, 6.62, 10.7]], poz: [1.42, 10.1], priv: [.95, 6.9] },
  { id: 'baie_2', nume: 'Baie', mp: '4,85 mp', grup: 'baie_2', et: 1, dr: [[6.88, 9.25, 6.92, 9.45]], poz: [7.35, 8.3], priv: [9.0, 7.8] },
  { id: 'baie_1', nume: 'Baie', mp: '4,85 mp', grup: 'baie_1', et: 1, dr: [[6.88, 9.25, 4.45, 6.92]], poz: [7.2, 5.45], priv: [8.6, 6.7] },
  { id: 'dormitor_1', nume: 'Dormitor', mp: '14,80 mp', grup: 'dormitor_1', et: 1, dr: [[1.9, 5.82, .2, 4.45]], poz: [5.2, 3.45], priv: [2.7, 1.3] },
  { id: 'dormitor_2', nume: 'Cameră de copil', scurt: 'Copil', mp: '12,80 mp', grup: 'dormitor_2', et: 1, dr: [[5.82, 9.25, .2, 4.45]], poz: [6.75, 4.0], priv: [7.85, 1.0] },
  { id: 'hol_e', nume: 'Hol', mp: '6,75 mp', grup: 'hol_e', et: 1, dr: [[1.9, 6.88, 4.45, 6.62]], poz: [6.3, 5.95], priv: [2.0, 5.6], eticheta: [4.65, 6.8, 4.6, 6.5] },
  { id: 'balcon', nume: 'Balcon', mp: '2,75 mp', grup: 'ext', et: 1, dr: [[6.95, 9.5, 9.5, 10.95]], poz: [7.7, 10.2], priv: [12, 13], afara: 1 },
];
// ce panoramă folosește fiecare grup pentru reflexii (restul o folosesc pe a lor)
export const GRUP_ENV = { ext: 'afara', curte: 'afara', departe: 'afara', verde: 'afara', sticla: 'afara' };
// cutia camerei (minim, maxim) și locul panoramei: x, înălțime, z
export const CUTII = {
  living: [[2.05, 0, .35], [9.10, 2.86, 4.35], [5.6, 1.35, 2.9]],
  hol: [[4.15, 0, 4.60], [6.15, 2.72, 9.25], [5.45, 1.4, 6.9]],
  bucatarie: [[6.40, 0, 4.60], [9.10, 2.86, 9.25], [8.1, 1.45, 6.3]],
  dormitor_p: [[.35, 0, 6.75], [3.90, 2.86, 10.50], [2.9, 1.4, 8.7]],
  baie_p: [[.35, -.30, 5.60], [4.50, 2.20, 6.50], [2.75, 1.1, 5.95]],
  scara: [[.35, 0, 4.60], [4.65, E + 2.46, 6.50], [3.2, 3.7, 5.05]],
  hol_e: [[2.175, E, 4.60], [6.80, E + 2.46, 6.50], [5.4, E + 1.4, 5.7]],
  dormitor_1: [[2.05, E, .35], [5.75, E + 2.60, 4.35], [4.9, E + 1.4, 3.3]],
  dormitor_2: [[5.90, E, .35], [9.10, E + 2.60, 4.35], [6.9, E + 1.4, 1.9]],
  dormitor_3: [[1.90, E, 6.75], [6.80, E + 2.60, 10.50], [5.4, E + 1.4, 8.9]],
  dressing: [[.35, E, 6.75], [1.75, E + 2.46, 10.50], [1.32, E + 1.4, 9.2]],
  baie_1: [[6.95, E, 4.60], [9.10, E + 2.46, 6.85], [7.75, E + 1.35, 5.85]],
  baie_2: [[6.95, E, 7.00], [9.10, E + 2.46, 9.25], [7.75, E + 1.35, 8.35]],
  terasa: null, afara: null,
};
// expunerea de zi a fiecărei camere, în trepte, ca în randările Cycles
export const EXPUNERI = { living: 1.83, bucatarie: 2.32, hol: 2.65, scara: 2.3, dormitor_p: 2.5, baie_p: 3.0, hol_e: 2.5, dormitor_1: 2.15, dormitor_2: 2.4, dormitor_3: 2.1, dressing: 2.5, baie_1: 2.5, baie_2: 2.5, terasa: 1.15, ext: .2, curte: .2, departe: .2, verde: .2 };
// oglinzile adevărate: doar direcția în care privesc; locul vine din geometrie
export const OGLINZI = { hol: { n: [1, 0, 0] }, baie_p: { n: [0, 0, -1] }, baie_1: { n: [0, 0, -1] }, baie_2: { n: [-1, 0, 0] }, dressing: { n: [0, 0, 1] } };
// de unde vine lumina în fiecare cameră (spre fereastră), pentru relieful texturilor
export const DIRECTII = {
  living: [.25, .35, -.9], bucatarie: [.8, .4, .45], hol: [0, .3, .95], dormitor_p: [-.6, .35, .7], baie_p: [-.95, .3, 0], scara: [-.8, .55, 0], hol_e: [-.5, .8, 0],
  dormitor_1: [0, .35, -.93], dormitor_2: [0, .35, -.93], dormitor_3: [.2, .35, .9], dressing: [0, .3, .95], baie_1: [.93, .35, 0], baie_2: [0, .4, .9], terasa: [.2, .4, -.9], ext: [.6, .5, .5], curte: [.6, .5, .5], departe: [.6, .5, .5],
};
// poarta pietonală de la stradă și locul de unde pornește turul
export const POARTA = { x0: 4.17, x1: 5.18, z: 14.8 };
// Plimbarea care merge singură. poz = unde te oprești; priv = spre ce te uiți când ajungi, apoi priv2 (x, z și, dacă trebuie, înălțimea); stai = câte secunde; vezi = cu câți metri înainte de oprire întorci privirea spre priv (altfel 1,5).
export const TRASEU = [
  { id: 'curte', poz: [4.70, 17.35], priv: [4.9, 10.5, 1.55], stai: 1.9 },
  { id: 'vestibul', poz: [5.25, 8.3], priv: [5.6, 4.4, 1.35], stai: .5 },
  { id: 'living', poz: [6.35, 3.7], priv: [2.9, 1.2], priv2: [8.6, 1.0, 1.0], stai: 4.2 },
  { id: 'terasa', poz: [7.9, -3.0], priv: [2.8, -.8, .9], priv2: [3.2, -2.6, .9], stai: 3 },
  { id: 'bucatarie', poz: [8.1, 5.3], priv: [7.05, 8.6], priv2: [8.9, 8.2, 1.0], stai: 3 },
  { id: 'dormitor_p', poz: [2.95, 9.75], priv: [1.2, 7.0], priv2: [.7, 8.6, .9], stai: 2.8, vezi: 3.6 },
  { id: 'baie_p', poz: [3.9, 6.05], priv: [.6, 5.8], stai: 2 },
  { id: 'dormitor_1', poz: [5.2, 3.45], priv: [2.7, 1.3], priv2: [3.6, .3, 4.4], stai: 2.8 },
  { id: 'dormitor_2', poz: [6.75, 4.0], priv: [7.85, 1.0], priv2: [8.9, 2.0, 4.0], stai: 2.8 },
  { id: 'baie_1', poz: [7.2, 5.45], priv: [8.6, 6.7], stai: 2 },
  { id: 'dormitor_3', poz: [6.2, 9.6], priv: [2.8, 7.4], priv2: [2.6, 9.8, 4.2], stai: 3 },
  { id: 'dressing', poz: [1.42, 10.1], priv: [.95, 6.9], stai: 1.8 },
  { id: 'balcon', poz: [7.9, 10.25], priv: [11.5, 14.5, 3.9], priv2: [4.7, 16, 2.4], stai: 3.4 },
];
