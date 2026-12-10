import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { Card } from '../../models';
import { ensureAppletSelected, sendApduCommand } from '../../services/apdu.service';
import { getWalletByStudentId } from '../../services/wallet.service';
import { decodeCardStatus, encodeGetCardStatus } from '../../utils/apduCodec';

export async function assertStudentPinVerified(studentId: string): Promise<void> {
  const card = await Card.findOne({
    where: { studentId, cardStatus: 'ACTIVE' },
    order: [['createdAt', 'DESC']],
  });
  if (!card) {
    throw new AppError(
      'Cần có thẻ sinh viên đang hoạt động (ACTIVE) và xác thực PIN để xem dữ liệu chi tiết.',
      403,
      'ACTIVE_CARD_REQUIRED'
    );
  }
  const sessionId = await ensureAppletSelected(card);
  const statusRes = await sendApduCommand({
    sessionId,
    cardId: card.cardId,
    commandName: 'GET_CARD_STATUS',
    commandHex: encodeGetCardStatus(),
  });
  const cardStatus = decodeCardStatus(statusRes.raw.data);
  if (!cardStatus.pinValidated) {
    throw new AppError(
      'Vui lòng xác thực mã PIN thẻ trước khi xem số dư và lịch sử giao dịch.',
      403,
      'PIN_NOT_VERIFIED'
    );
  }
}

export async function handleGetMyWallet(req: Request, res: Response): Promise<void> {
  const studentId = req.user?.studentId;
  if (!studentId) {
    throw new AppError('Only student accounts have a personal wallet', 403, 'FORBIDDEN');
  }

  await assertStudentPinVerified(studentId);
  const wallet = await getWalletByStudentId(studentId);
  res.status(200).json({ success: true, data: wallet });
}
