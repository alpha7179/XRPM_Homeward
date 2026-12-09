export default function PixelCat({ small = false }: { small?: boolean }) {
  return <span className={`pixel-cat ${small ? 'pixel-cat-small' : ''}`} aria-hidden="true"><i /><b /><em /></span>;
}
