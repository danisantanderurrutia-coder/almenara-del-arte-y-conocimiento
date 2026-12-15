// Logos y nombres propuestos. Marcas monocromas (currentColor) sobre viewBox 48x48.
(function () {
  const S = 'fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square"';
  const wrap = (inner) => `<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true">${inner}</svg>`;
  const LOGOS = [
    { id: 1, name: 'Viñetas', svg: wrap(`<g ${S}><rect x="6" y="6" width="36" height="36"/><path d="M6 24h36M24 6v18"/></g>`) },
    { id: 2, name: 'Páginas', svg: wrap(`<g ${S}><path d="M8 12h32M8 24h32M8 36h20"/></g>`) },
    { id: 3, name: 'Libro abierto', svg: wrap(`<g ${S}><path d="M24 12v26M24 12C18 8 11 8 6 10v26c5-2 12-2 18 2 6-4 13-4 18-2V10c-5-2-12-2-18 2z" stroke-linejoin="miter"/></g>`) },
    { id: 4, name: 'Cuadrícula', svg: wrap(`<g fill="currentColor"><rect x="7" y="7" width="15" height="15"/><rect x="26" y="7" width="15" height="15" opacity=".45"/><rect x="7" y="26" width="15" height="15" opacity=".45"/><rect x="26" y="26" width="15" height="15"/></g>`) },
    { id: 5, name: 'Corchetes', svg: wrap(`<g ${S}><path d="M16 8H8v32h8M32 8h8v32h-8"/></g><circle cx="24" cy="24" r="3.5" fill="currentColor"/>`) },
    { id: 6, name: 'Capas', svg: wrap(`<g ${S} stroke-linejoin="miter"><path d="M24 6l18 9-18 9-18-9z"/><path d="M6 24l18 9 18-9"/><path d="M6 33l18 9 18-9"/></g>`) },
    { id: 7, name: 'Brújula', svg: wrap(`<g ${S}><circle cx="24" cy="24" r="17"/></g><path d="M24 11l5 13-5 13-5-13z" fill="currentColor"/>`) },
    { id: 8, name: 'Trazo', svg: wrap(`<g ${S}><path d="M10 38L34 10"/></g><circle cx="38" cy="38" r="3.5" fill="currentColor"/>`) },
    { id: 9, name: 'Hexágono', svg: wrap(`<g ${S} stroke-linejoin="miter"><path d="M24 5l17 10v18L24 43 7 33V15z"/></g><circle cx="24" cy="24" r="3.5" fill="currentColor"/>`) },
    { id: 11, name: 'Almenara', svg: wrap(`<g ${S} stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 43l2.5-20h7L30 43M13 43h22M16.5 23h15M18 19h12"/><path d="M19.5 19l1.5-5.5h6l1.5 5.5"/></g><path d="M24 4.5l1.7 5.3 5.3 1.7-5.3 1.7L24 18.5l-1.7-5.3-5.3-1.7 5.3-1.7z" fill="currentColor"/><g ${S} stroke-width="1.8" stroke-linecap="round" opacity="0.75"><path d="M7 11.5h5.5M35.5 11.5H41M10.5 5.5l4 3M37.5 5.5l-4 3"/></g><circle cx="40.5" cy="19.5" r="1.4" fill="currentColor" opacity="0.8"/><circle cx="8.5" cy="21" r="1.2" fill="currentColor" opacity="0.7"/>`) },
    { id: 10, name: 'Monograma', svg: wrap(`<g ${S}><path d="M10 40V8h18a9 9 0 010 18H10"/><path d="M28 26l12 14"/></g>`) }
  ];
  const NAMES = [
    ['Almenara del Arte y el Conocimiento', 'Nombre elegido'],
    ['Almenara de los Sueños', 'Nombre anterior'],
    ['Archivo', 'Repositorio de obras y materiales'],
    ['Scriptorium', 'Sala histórica de copia y escritura'],
    ['Bitácora', 'Registro continuo de trabajo'],
    ['Legajo', 'Conjunto ordenado de documentos'],
    ['Taller', 'Espacio de producción'],
    ['Gabinete', 'Sala de estudio y consulta'],
    ['Registro de Obras', 'Descripción literal y técnica'],
    ['Índice', 'Punto de entrada a todos los proyectos'],
    ['Obrador', 'Lugar donde se hace la obra'],
    ['Folio', 'Unidad de hoja de manuscrito'],
    ['Escritorio', 'Mesa de trabajo cotidiana'],
    ['Gestor de Proyectos', 'Neutro y funcional']
  ];
  const KEY = 'brand-choice-v4';
  const DEFAULT = { logo: 11, name: 'Almenara del Arte y el Conocimiento' };
  const get = () => {
    let c = DEFAULT;
    try { c = Object.assign({}, DEFAULT, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
    const l = LOGOS.find((x) => x.id === c.logo) || LOGOS[0];
    return { svg: l.svg, name: c.name, logo: l.id };
  };
  const set = (patch) => {
    let c = {};
    try { c = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
    localStorage.setItem(KEY, JSON.stringify(Object.assign(c, patch)));
  };
  window.BRAND = { LOGOS, NAMES, get, set };
})();
