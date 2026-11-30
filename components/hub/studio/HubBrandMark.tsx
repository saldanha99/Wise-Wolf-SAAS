import React from 'react';

// Logo oficial da Wise Wolf no Estúdio: a versão clara no escuro e a escura no claro, pelo token --hs-logo
// (public/assets/brand/wise-wolf-logo-{light,ink}-20261130.webp, copiadas do site). White label troca o token.
const HubBrandMark: React.FC<{ subtitle?: string }> = ({ subtitle }) => (
  <span className="hs-brand">
    <span className="hs-brand__logo" role="img" aria-label="Wise Wolf" />
    {subtitle && <small style={{ borderLeft: '1px solid var(--hs-line-strong)', paddingLeft: 10 }}>Hub<br />{subtitle}</small>}
  </span>
);

export default HubBrandMark;
