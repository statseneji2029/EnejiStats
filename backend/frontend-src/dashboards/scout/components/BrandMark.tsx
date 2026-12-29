/** BrandMark — the EnejiStats wordmark with the football dot over the "ji". */
export default function BrandMark() {
  return (
    <span class="brand-mark" role="img" aria-label="EnejiStats">
      <span aria-hidden="true">Ene</span>
      <span class="brand-mark__ji" aria-hidden="true"><span class="brand-mark__ball"></span>ȷı</span>
      <span class="brand-mark__gold" aria-hidden="true">Stats</span>
    </span>
  );
}
