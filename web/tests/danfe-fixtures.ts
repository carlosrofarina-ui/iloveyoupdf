/** Synthetic NF-e / NFC-e XML (fictitious companies, valid check digits). Never real third-party notes. */
import { makeKey } from "@/lib/invoice/nfe";

export const CNPJ = "11222333000181";
export type Opts = { model?: "55" | "65"; items?: number; proc?: boolean; env?: "1" | "2"; version?: string; key?: string; nNF?: number; longDesc?: boolean };

export function nfeXml(o: Opts = {}): string {
  const model = o.model ?? "55", nNF = o.nNF ?? 1234, items = o.items ?? 2;
  const key = o.key ?? makeKey({ uf: "35", yymm: "2611", cnpj: CNPJ, model, series: 1, number: nNF, code: "00012345" });
  const det = Array.from({ length: items }, (_, i) => `<det nItem="${i + 1}"><prod><cProd>P${i + 1}</cProd><cEAN>SEM GTIN</cEAN><xProd>${o.longDesc ? "Produto de teste com uma descrição bem longa para quebrar em várias linhas no DANFE & conferir a paginação " : "Caneta esferográfica azul "}${i + 1}</xProd><NCM>96081000</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>2.0000</qCom><vUnCom>1.5000000000</vUnCom><vProd>3.00</vProd></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>3.00</vBC><pICMS>18.00</pICMS><vICMS>0.54</vICMS></ICMS00></ICMS></imposto></det>`).join("");
  const total = (items * 3).toFixed(2);
  const nfe = `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe versao="${o.version ?? "4.00"}" Id="NFe${key}"><ide><cUF>35</cUF><cNF>00012345</cNF><natOp>Venda de mercadoria</natOp><mod>${model}</mod><serie>1</serie><nNF>${nNF}</nNF><dhEmi>2026-11-05T10:20:30-03:00</dhEmi><dhSaiEnt>2026-11-05T11:00:00-03:00</dhSaiEnt><tpNF>1</tpNF><tpAmb>${o.env ?? "2"}</tpAmb><tpEmis>1</tpEmis><finNFe>1</finNFe></ide>`
    + `<emit><CNPJ>${CNPJ}</CNPJ><xNome>Papelaria Exemplo Fictícia Ltda</xNome><xFant>Papelaria Exemplo</xFant><enderEmit><xLgr>Rua das Flores</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP><fone>1130000000</fone></enderEmit><IE>111111111111</IE><CRT>3</CRT></emit>`
    + `<dest><CPF>52998224725</CPF><xNome>Cliente de Teste</xNome><enderDest><xLgr>Av. Brasil</xLgr><nro>200</nro><xBairro>Jardim</xBairro><xMun>Campinas</xMun><UF>SP</UF><CEP>13000000</CEP></enderDest><indIEDest>9</indIEDest></dest>`
    + det
    + `<total><ICMSTot><vBC>${total}</vBC><vICMS>${(items * 0.54).toFixed(2)}</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vProd>${total}</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vIPI>0.00</vIPI><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>${total}</vNF><vTotTrib>1.10</vTotTrib></ICMSTot></total>`
    + `<transp><modFrete>${model === "65" ? "9" : "0"}</modFrete>${model === "55" ? "<transporta><CNPJ>11222333000181</CNPJ><xNome>Transportes Fictícios</xNome><xMun>São Paulo</xMun><UF>SP</UF></transporta><vol><qVol>1</qVol><esp>CAIXA</esp><pesoL>1.200</pesoL><pesoB>1.500</pesoB></vol>" : ""}</transp>`
    + (model === "55" ? `<cobr><fat><nFat>1234</nFat><vOrig>${total}</vOrig><vLiq>${total}</vLiq></fat><dup><nDup>001</nDup><dVenc>2026-12-05</dVenc><vDup>${total}</vDup></dup></cobr>` : "")
    + `<pag><detPag><tPag>${model === "65" ? "17" : "15"}</tPag><vPag>${total}</vPag></detPag></pag><infAdic><infCpl>Documento de teste sintético. Sem valor fiscal.</infCpl></infAdic></infNFe>`
    + (model === "65" ? `<infNFeSupl><qrCode><![CDATA[https://www.homologacao.nfce.fazenda.sp.gov.br/qrcode?p=${key}|2|2|1|ABCDEF]]></qrCode><urlChave>https://www.homologacao.nfce.fazenda.sp.gov.br/consulta</urlChave></infNFeSupl>` : "")
    + `</NFe>`;
  if (o.proc === false) return `<?xml version="1.0" encoding="UTF-8"?>${nfe}`;
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">${nfe}<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><chNFe>${key}</chNFe><dhRecbto>2026-11-05T10:21:00-03:00</dhRecbto><nProt>135260000000001</nProt><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></nfeProc>`;
}
