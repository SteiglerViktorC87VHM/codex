import { designChoices, designNumbers, normalizeBuilderDesign, type BuilderDesign } from '@/src/lib/builder-design';
import { builderPixels } from '@/src/lib/builder-layout';
import type { PageBlock } from '@/src/lib/builder-blocks';

const input = 'min-w-0 w-full rounded border border-white/10 bg-slate-950 p-2';
const section = 'space-y-3 rounded-lg border border-white/10 p-3 text-xs';
const summaries = 'cursor-pointer py-1 font-semibold';

const geometry = [
  ['minWidth', 'Minimum szélesség'], ['maxWidth', 'Maximum szélesség'],
  ['minHeight', 'Minimum magasság'], ['maxHeight', 'Maximum magasság'],
  ['marginTop', 'Felső margó'], ['marginRight', 'Jobb margó'],
  ['marginBottom', 'Alsó margó'], ['marginLeft', 'Bal margó'],
  ['paddingTop', 'Felső belső térköz'], ['paddingRight', 'Jobb belső térköz'],
  ['paddingBottom', 'Alsó belső térköz'], ['paddingLeft', 'Bal belső térköz'],
] as const;

export default function BuilderDesignSettings({ block, update }: {
  block: PageBlock;
  update(key: string, value: unknown, style: boolean, historyKey?: string): void;
}) {
  const design = block.styles.design ?? {};
  const set = (key: keyof BuilderDesign, value: number | string | undefined) => {
    const next = { ...design, [key]: value };
    if (value === undefined) delete next[key];
    update('design', next, true, `design.${key}`);
  };
  const quantity = (name: keyof typeof designNumbers, label: string, disabled: boolean = false) => {
    const [min, max] = designNumbers[name];
    return <label className="grid gap-1" key={name}>{label}
      <input className={input} type="number" min={min} max={max} step={name === 'fontWeight' ? 100 : 1}
        disabled={disabled} value={design[name] ?? ''} placeholder="Alapérték" onChange={event => {
          const { value, valueAsNumber } = event.target;
          if (!value) set(name, undefined);
          else if (Number.isSafeInteger(valueAsNumber)) set(name, Math.min(max, Math.max(min, valueAsNumber)));
        }} />
    </label>;
  };
  const color = (name: 'borderColor' | 'gradientColor' | 'color', label: string) => <label className="grid gap-1">{label}
    <span className="flex items-center gap-2">
      <input type="color" value={design[name] ?? '#000000'} onChange={event => set(name, event.target.value)} />
      {design[name] && <button type="button" className="min-h-9 underline" onClick={() => set(name, undefined)}>Alapérték</button>}
    </span>
  </label>;
  const choice = (name: keyof typeof designChoices, label: string, options: readonly string[]) => <label className="grid gap-1">{label}
    <select aria-label={label} className={input} value={design[name] ?? ''} onChange={event => set(name, event.target.value || undefined)}>
      <option value="">Alapérték</option>
      {designChoices[name].map((value, i) => <option key={value} value={value}>{options[i]}</option>)}
    </select>
  </label>;
  return <div data-builder-design-for={block.id} className="mt-4 grid gap-2">
    <details className={section}>
      <summary className={summaries}>Méretek és térközök</summary>
      <div className="grid grid-cols-2 gap-2">
        {block.styles.layoutMode !== 'free' && (['width', 'height'] as const).map(field => <label className="grid gap-1" key={field}>
          {field === 'width' ? 'Szélesség (px)' : 'Magasság (px)'}
          <input className={input} type="number" min={1} max={field === 'width' ? 2400 : 4000} placeholder="Automatikus"
            disabled={block.styles.sizeLocked} value={builderPixels(block.styles[field]) || ''}
            onChange={event => {
              const { valueAsNumber } = event.target;
              update(field, Number.isFinite(valueAsNumber)
                ? `${Math.min(field === 'width' ? 2400 : 4000, Math.max(1, valueAsNumber))}px`
                : 'auto', true);
            }} />
        </label>)}
        {geometry.map(([key, label]) => block.styles.layoutMode === 'free' && key.startsWith('margin')
          ? null : quantity(key, label, Boolean(block.styles.sizeLocked && /^(min|max)/.test(key))))}
        {['EMPTY_BOX', 'PRODUCT_GRID', 'REVIEWS', 'NAV', 'GALLERY', 'CAROUSEL', 'CATEGORY_GRID'].includes(block.type) &&
          quantity('gap', 'Elemek közötti térköz')}
        {block.type === 'EMPTY_BOX' && quantity('columnWidth', 'Oszlop minimumszélessége')}
        {block.type !== 'IMAGE' && block.type !== 'LOGO' && <label className="col-span-2 flex items-center gap-2">
          <input type="checkbox" checked={block.styles.lockAspectRatio ?? false}
            onChange={event => update('lockAspectRatio', event.target.checked, true)} /> Képarány megtartása
        </label>}
      </div>
    </details>
    <details className={section}>
      <summary className={summaries}>Háttér, keret és hatások</summary>
      <div className="grid grid-cols-2 gap-2">
        {color('gradientColor', 'Színátmenet végszíne')}
        {color('borderColor', 'Keretszín')}
        {quantity('borderWidth', 'Keretvastagság')}
        {quantity('borderRadius', 'Lekerekítés')}
        {quantity('opacity', 'Átlátszatlanság (%)')}
        {choice('shadow', 'Árnyék', ['Ki', 'Enyhe', 'Erős'])}
        {choice('hover', 'Rámutatás', ['Ki', 'Világosítás', 'Sötétítés'])}
        {choice('animation', 'Animáció', ['Ki', 'Előtűnés'])}
      </div>
      <label className="grid gap-1">Háttérkép HTTPS-címe
        <input key={design.backgroundImage ?? ''} className={input} type="url" maxLength={2048} defaultValue={design.backgroundImage ?? ''}
          onBlur={event => {
            const field = event.currentTarget;
            const value = field.value.trim();
            const normalized = normalizeBuilderDesign({ backgroundImage: value })?.backgroundImage;
            field.setCustomValidity(!value || normalized ? '' : 'Adj meg egy érvényes HTTPS-képcímet.');
            if (!value || normalized) set('backgroundImage', normalized);
            else field.reportValidity();
          }} />
      </label>
    </details>
    {!['EMPTY_BOX', 'DIVIDER'].includes(block.type) && <details className={section}>
      <summary className={summaries}>Tipográfia</summary>
      <div className="grid grid-cols-2 gap-2">
        {color('color', 'Betűszín')}
        {choice('fontFamily', 'Betűcsalád', ['Talpatlan', 'Talpas', 'Fix szélességű'])}
        {quantity('fontSize', 'Betűméret')}
        {quantity('fontWeight', 'Betűvastagság')}
        {quantity('lineHeight', 'Sormagasság')}
        {quantity('letterSpacing', 'Betűköz')}
      </div>
    </details>}
  </div>;
}
