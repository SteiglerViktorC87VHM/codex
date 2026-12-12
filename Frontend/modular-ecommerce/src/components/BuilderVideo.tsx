import { builderVideoUrl, builderVideoAssetUrl, type PageBlock } from '@/src/lib/builder-blocks';

export default function BuilderVideo({ content, editing = false }: { content: PageBlock['content']; editing?: boolean }) {
  const src = builderVideoUrl(content.url);
  const poster = builderVideoAssetUrl(content.poster, /\.(avif|gif|jpe?g|png|webp)$/i);
  const captions = builderVideoAssetUrl(content.captions, /\.vtt$/i);
  return <figure className="w-full min-w-0 p-4">
    {src ? <video key={src} src={src} poster={poster} controls={!editing} playsInline preload="none"
      crossOrigin={captions ? 'anonymous' : undefined}
      className="mx-auto block aspect-video max-h-[60vh] w-full rounded-lg bg-black object-contain"
      aria-label={content.caption || 'Videó'}>
      {captions && <track kind="captions" src={captions} srcLang="hu" label="Magyar" />}
    </video> : <div className="grid aspect-video max-h-[60vh] place-items-center rounded-lg border border-dashed p-4 text-sm">
      {editing ? 'Adj meg egy közvetlen videó URL-t.' : 'A videó nem érhető el.'}
    </div>}
    {content.caption && <figcaption className="mt-2 text-center text-sm">{content.caption}</figcaption>}
  </figure>;
}
