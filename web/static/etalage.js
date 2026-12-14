// Etalagepagina: de laag-voor-laag-stapper en de dag/nacht-schuif. Geen afhankelijkheden.
const STEPS = [
  ['/etalage/plain.jpg', 'De kale vorm: elk gebouw als eenvoudig model, met de daken zoals de 3D BAG ze uit laserscans heeft gemeten.'],
  ['/etalage/dag.jpg', 'Licht en schaduw van de zon van dat moment, gevelkleuren naar bouwjaar en gebruik, bomen en straten uit de BGT.'],
  ['/etalage/nacht.jpg', 'Nacht: de lantaarnpalen uit de BGT gaan aan, de ramen lichten op en de stad kleurt blauw.'],
];
const img = document.getElementById('stepimg'), cap = document.getElementById('stepcap'), btns = [...document.querySelectorAll('#steps button')];
const show = (i) => { img.src = STEPS[i][0]; cap.textContent = STEPS[i][1]; btns.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j))); };
btns.forEach((b) => b.addEventListener('click', () => show(+b.dataset.i))); show(0);
const cmp = document.getElementById('cmp'), range = cmp.querySelector('input');
range.addEventListener('input', () => cmp.style.setProperty('--p', range.value + '%'));
