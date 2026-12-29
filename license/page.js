import { installGallery, paintings } from '../gallery.js?v=5ea7d44baf24';

const hero = document.querySelector('#welcome');
const bridge = paintings.find(work => work.id === 'bridge');
installGallery(hero, [bridge]);
new IntersectionObserver(([entry]) => {
  hero.toggleAttribute('data-sleeping', !entry.isIntersecting);
}).observe(hero);
