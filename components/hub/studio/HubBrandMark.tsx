import React, { useState } from 'react';

// Lugar único da marca no Estúdio. Quando o logo novo chegar (Canal Dark/Codex), basta salvar
// public/assets/hub/brand/hub-mark.svg (símbolo) — aparece aqui sem mudar código.
export const HUB_BRAND_MARK_URL = '/assets/hub/brand/hub-mark.svg';

const HubBrandMark: React.FC<{ subtitle?: string; compact?: boolean }> = ({ subtitle, compact }) => {
  const [hasLogo, setHasLogo] = useState(true);
  return (
    <span className="hs-brand">
      <span className="hs-brand__mark" aria-hidden="true">
        {hasLogo ? <img src={HUB_BRAND_MARK_URL} alt="" onError={() => setHasLogo(false)} /> : 'W'}
      </span>
      {!compact && <span>Wise Wolf Hub{subtitle && <small>{subtitle}</small>}</span>}
    </span>
  );
};

export default HubBrandMark;
