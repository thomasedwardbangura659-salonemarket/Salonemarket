import qrcode from "./qrcode-generator";

export function createTicketQrSvg(value: string): string {
  const code = qrcode(0, "M");
  code.addData(value);
  code.make();
  return code.createSvgTag({ cellSize: 5, margin: 4, scalable: true });
}
