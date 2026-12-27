import qrcode from "./qrcode-generator";

type TicketQrCode = {
  addData(value: string): void;
  make(): void;
  createSvgTag(options: { cellSize: number; margin: number; scalable: boolean; alt?: string }): string;
};
type TicketQrFactory = (typeNumber: number, errorCorrectionLevel: "L" | "M" | "Q" | "H") => TicketQrCode;

const createQr = qrcode as unknown as TicketQrFactory;

export function createTicketQrSvg(value: string): string {
  const code = createQr(0, "M");
  code.addData(value);
  code.make();
  return code.createSvgTag({
    cellSize: 5,
    margin: 4,
    scalable: true,
    alt: "CITYMarket ticket registration QR code",
  });
}
