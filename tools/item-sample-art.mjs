// Phase 7 approval samples only. Not imported by the game. Original pixel
// authoring; every resolved colour comes from styles/theme.css through C.
import { ramp, OUTLINE_TOKEN } from '../src/art/palette.js';
import { createSpriteCache } from '../src/art/surface.js';

export const ITEM_SAMPLES = Object.freeze([
  { id:'axe', name:'Axe' }, { id:'wateringCan', name:'Watering can' },
  { id:'seed:turnip', name:'Turnip seeds' }, { id:'crop:turnip', name:'Turnip' },
  { id:'wood', name:'Wood' }, { id:'stone', name:'Stone' }
]);

export function createItemSampleArt(C) {
  const cache=createSpriteCache(6), ink=C(OUTLINE_TOKEN), R=(m,i)=>ramp(C,m,i);
  return { icon(id) {
    if(!ITEM_SAMPLES.some(item=>item.id===id))return null;
    return cache.get(id,32,32,px=>{
      // Raster polygons use pixel centres: no Canvas antialiasing, rotations,
      // fractional placement or half-transparent edge pixels.
      const poly=(points,color)=>{
        const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0]));
        const minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1]));
        for(let y=minY;y<maxY;y++)for(let x=minX;x<maxX;x++){
          let inside=false;
          for(let i=0,j=points.length-1;i<points.length;j=i++){
            const [xi,yi]=points[i],[xj,yj]=points[j];
            if((yi>y+.5)!==(yj>y+.5)&&x+.5<(xj-xi)*(y+.5-yi)/(yj-yi)+xi)inside=!inside;
          }
          if(inside)px(x,y,1,1,color);
        }
      };
      const line=(x0,y0,x1,y1,color,width=1)=>{
        const dx=Math.abs(x1-x0),sx=x0<x1?1:-1,dy=-Math.abs(y1-y0),sy=y0<y1?1:-1;
        let err=dx+dy;
        for(;;){
          px(x0,y0,width,width,color);
          if(x0===x1&&y0===y1)break;
          const e2=err*2;if(e2>=dy){err+=dy;x0+=sx}if(e2<=dx){err+=dx;y0+=sy}
        }
      };
      if(id==='axe'){
        // Hickory haft and a broad, bevelled single-bit steel head.
        line(5,26,18,7,ink,4);
        line(6,26,19,7,R('wood',1),2);
        line(6,25,18,8,R('wood',3));line(7,25,19,8,R('wood',2));
        px(5,27,3,2,R('wood',0));px(6,27,1,1,R('wood',4));
        poly([[12,5],[17,3],[20,5],[23,6],[28,4],[29,5],[30,12],[28,17],[26,18],[23,15],[23,12],[20,10],[17,10],[14,11],[12,9]],ink);
        poly([[13,6],[17,4],[20,6],[23,7],[27,6],[28,6],[29,12],[27,16],[26,17],[24,14],[24,11],[20,9],[17,9],[14,10],[13,9]],R('stone',2));
        poly([[14,6],[17,5],[21,7],[23,8],[20,9],[17,8],[14,9]],R('stone',3));
        poly([[23,8],[27,6],[28,8],[28,12],[26,15],[25,14],[25,11]],R('stone',3));
        poly([[24,8],[27,7],[28,9],[27,12],[26,12],[25,10]],R('stone',4));
        line(28,12,26,16,R('stone',4));
        poly([[21,9],[24,11],[24,14],[26,17],[24,15],[23,12],[20,10]],R('stone',1));
        // Steel poll to the left and dark eye around the wooden wedge.
        px(13,6,2,3,R('stone',4));px(16,5,3,4,ink);
        px(17,5,1,3,R('wood',4));px(18,6,1,3,R('wood',2));
      }else if(id==='wateringCan'){
        // Hollow carry handle remains visibly open above the rounded body.
        poly([[8,10],[8,5],[10,3],[18,3],[21,6],[21,12],[18,12],[18,7],[16,6],[12,6],[11,8],[11,11]],ink);
        line(9,6,11,4,R('water',4));line(12,4,17,4,R('water',4));
        line(19,6,19,10,R('water',1));
        // Long upward spout with a rose/nozzle, not a teapot's short lip.
        poly([[21,17],[23,13],[25,8],[28,8],[29,11],[27,16],[23,22]],ink);
        poly([[22,17],[25,12],[26,9],[27,10],[26,15],[23,20]],R('water',2));
        line(23,16,26,10,R('water',4));
        poly([[25,6],[28,5],[30,9],[29,12],[27,12],[25,9]],ink);
        poly([[26,7],[28,6],[29,9],[28,11],[27,10]],R('stone',3));
        px(27,7,1,1,R('stone',4));px(28,9,1,1,R('stone',0));
        // Ovoid can body, rolled rim, cool right edge, lit left panel.
        poly([[5,11],[8,9],[18,9],[22,12],[23,24],[20,28],[7,28],[4,25],[3,15]],ink);
        poly([[6,12],[9,10],[17,10],[21,13],[22,24],[19,27],[8,27],[5,24],[4,15]],R('water',2));
        poly([[5,15],[7,13],[11,13],[10,25],[7,25],[5,23]],R('water',3));
        poly([[17,13],[20,14],[21,24],[19,26],[16,26]],R('water',1));
        px(7,15,2,7,R('water',4));px(7,14,4,1,R('water',4));
        px(5,11,15,2,R('water',0));px(7,11,11,1,R('water',4));
        px(6,24,14,2,R('water',0));px(7,24,11,1,R('water',3));
        // Stamped water-drop badge.
        poly([[14,16],[17,20],[16,23],[13,23],[12,21],[13,18]],R('water',0));
        poly([[14,18],[16,20],[15,22],[14,22],[13,20]],R('water',4));
      }else if(id==='seed:turnip'){
        // Cream paper packet with a folded corner, crimped seams and a
        // crop-specific label illustration. Not a generic seed-bag symbol.
        poly([[7,3],[21,3],[26,8],[26,28],[7,28],[5,26],[5,5]],ink);
        poly([[7,4],[20,4],[25,9],[25,26],[7,27],[6,25],[6,6]],C('--color-cream'));
        px(7,5,2,20,C('--color-white'));px(23,10,2,16,R('stone',3));
        poly([[20,4],[25,9],[20,9]],R('stone',3));poly([[21,5],[24,8],[21,8]],C('--color-white'));
        px(7,7,12,1,R('wood',3));px(7,24,16,2,R('foliage',1));px(8,24,14,1,R('foliage',3));
        for(let x=9;x<20;x+=3)px(x,5,1,1,R('wood',3));
        // Miniature of the matching cream turnip, including its neck/root.
        line(15,16,13,10,R('foliage',0),2);line(16,15,19,11,R('foliage',0),2);
        px(11,10,4,2,R('foliage',3));px(17,10,4,2,R('foliage',2));
        px(12,10,2,1,R('foliage',4));px(16,12,2,3,R('foliage',1));
        poly([[12,15],[19,15],[21,18],[19,21],[16,23],[12,21],[10,18]],ink);
        poly([[12,16],[18,16],[20,18],[18,20],[16,22],[12,20],[11,18]],R('stone',3));
        px(12,16,6,2,C('--color-berry'));px(12,18,6,2,C('--color-cream'));
        px(12,18,3,1,C('--color-white'));px(16,20,1,2,C('--color-cream'));
        // Two loose brown seeds at the lower right, separate from the packet.
        px(27,24,3,3,ink);px(27,24,2,2,R('wood',2));px(27,24,1,1,R('wood',4));
        px(25,29,3,2,ink);px(26,29,1,1,R('wood',3));
      }else if(id==='crop:turnip'){
        // Broad cream root with a warm blush neck and jagged leafy crown.
        poly([[15,17],[12,12],[7,11],[4,7],[5,3],[10,4],[15,11],[14,4],[17,1],[20,3],[19,10],[23,5],[28,5],[28,9],[23,13],[19,15],[18,19]],ink);
        poly([[14,16],[11,11],[7,10],[5,7],[6,4],[9,5],[14,12]],R('foliage',2));
        poly([[6,5],[8,5],[12,10],[9,9],[6,7]],R('foliage',4));
        poly([[16,15],[15,5],[17,3],[19,4],[17,14]],R('foliage',3));
        line(16,5,16,11,R('foliage',4));
        poly([[18,16],[22,9],[25,6],[27,6],[26,9],[22,12]],R('foliage',2));
        line(21,11,25,7,R('foliage',4));line(15,16,12,10,R('foliage',0));
        poly([[10,15],[21,15],[25,18],[25,23],[22,27],[19,28],[17,31],[15,31],[15,28],[10,27],[6,23],[6,19]],ink);
        poly([[11,16],[20,16],[24,19],[24,22],[21,26],[18,27],[16,30],[16,27],[11,26],[7,22],[7,19]],R('stone',3));
        poly([[10,17],[21,17],[23,19],[22,21],[8,21],[8,19]],C('--color-berry'));
        poly([[9,20],[22,20],[22,23],[19,26],[12,25],[8,22]],C('--color-cream'));
        poly([[9,20],[15,20],[13,23],[10,23],[8,21]],C('--color-white'));
        px(11,17,5,1,C('--color-cream'));px(15,26,3,2,C('--color-cream'));
        px(21,22,1,2,R('stone',4));
      }else if(id==='wood'){
        // Back log and its cut end, then a second diagonal log in front.
        poly([[8,5],[24,7],[28,10],[28,15],[24,18],[7,14],[5,10]],ink);
        poly([[9,6],[24,8],[27,11],[26,15],[23,16],[8,13],[6,10]],R('wood',2));
        poly([[9,6],[23,8],[25,10],[9,9],[7,10]],R('wood',4));
        line(11,11,24,13,R('wood',0));line(14,8,23,10,R('wood',1));
        poly([[23,8],[27,10],[27,14],[24,17],[21,14],[21,10]],R('wood',0));
        poly([[23,9],[26,11],[26,14],[24,16],[22,14],[22,11]],R('wood',4));
        px(23,11,2,3,R('wood',1));px(23,11,1,2,R('wood',3));
        poly([[3,19],[7,15],[23,11],[28,14],[29,18],[25,22],[11,28],[6,28],[3,25]],ink);
        poly([[7,16],[23,12],[27,15],[28,18],[24,21],[10,27],[5,24],[4,20]],R('wood',1));
        poly([[7,17],[22,13],[26,15],[23,17],[10,22],[5,21]],R('wood',3));
        line(10,18,22,14,R('wood',4));line(12,22,25,17,R('wood',0));
        line(15,23,24,20,R('wood',2));px(19,18,3,1,R('wood',1));
        // Stepped elliptical cut face and nested growth rings.
        poly([[5,18],[9,17],[13,20],[14,24],[11,28],[6,28],[3,25],[3,21]],ink);
        poly([[5,19],[9,18],[12,21],[13,24],[10,27],[6,27],[4,24],[4,21]],R('wood',4));
        poly([[6,20],[9,20],[11,22],[11,25],[9,26],[6,25],[5,23]],R('wood',1));
        poly([[7,21],[9,21],[10,23],[9,25],[7,24],[6,22]],R('wood',3));
        px(8,22,1,2,R('wood',0));line(11,26,13,26,R('wood',0));
      }else if(id==='stone'){
        // Uneven mineral silhouette and large planar facets, not a grey ball.
        poly([[3,15],[8,7],[17,4],[23,7],[28,16],[26,24],[19,28],[8,27],[2,22]],ink);
        poly([[4,15],[9,8],[17,5],[22,8],[27,16],[25,23],[19,27],[9,26],[3,21]],R('stone',2));
        poly([[4,15],[9,8],[17,5],[18,11],[12,17]],R('stone',4));
        poly([[13,17],[18,11],[22,8],[26,16],[22,20]],R('stone',3));
        poly([[4,16],[12,18],[18,26],[9,25],[4,21]],R('stone',1));
        poly([[18,26],[22,21],[26,17],[24,23]],R('stone',0));
        line(10,9,15,7,R('stone',4));line(9,10,6,14,R('stone',3));
        // Forked crack terminates inside the face; small lit mineral seam.
        line(18,12,16,16,R('stone',1));line(16,16,18,20,R('stone',1));
        line(16,16,13,16,R('stone',1));px(20,14,2,1,R('stone',4));
        poly([[25,25],[28,24],[30,27],[28,30],[24,29],[23,27]],ink);
        poly([[25,25],[27,25],[29,27],[27,29],[24,28]],R('stone',2));
        px(25,25,2,1,R('stone',4));px(24,26,2,1,R('stone',3));
      }
    });
  }};
}
