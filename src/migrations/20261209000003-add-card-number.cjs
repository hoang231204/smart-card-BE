'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = await queryInterface.describeTable('cards');

    if (!table.card_number) {
      await queryInterface.addColumn('cards', 'card_number', {
        type: Sequelize.STRING(32),
        allowNull: true,
        after: 'card_id',
      });
    }

    // Backfill existing cards that do not yet have a card_number: SSC-YYYY-NNNNNN
    const [rows] = await queryInterface.sequelize.query(
      'SELECT card_id, created_at, card_number FROM cards ORDER BY created_at ASC, card_id ASC'
    );

    const maxSeqByYear = new Map();
    for (const row of rows) {
      if (row.card_number) {
        const match = /^SSC-(\d{4})-(\d+)$/.exec(String(row.card_number));
        if (match) {
          const yr = match[1];
          const seq = Number(match[2]);
          if (seq > (maxSeqByYear.get(yr) || 0)) {
            maxSeqByYear.set(yr, seq);
          }
        }
      }
    }

    for (const row of rows) {
      if (row.card_number) continue;
      const createdDate = row.created_at ? new Date(row.created_at) : new Date();
      const year = String(
        Number.isNaN(createdDate.getTime()) ? new Date().getFullYear() : createdDate.getFullYear()
      );
      const nextSeq = (maxSeqByYear.get(year) || 0) + 1;
      maxSeqByYear.set(year, nextSeq);
      const cardNumber = `SSC-${year}-${String(nextSeq).padStart(6, '0')}`;

      await queryInterface.sequelize.query(
        'UPDATE cards SET card_number = :cardNumber WHERE card_id = :cardId',
        {
          replacements: { cardNumber, cardId: row.card_id },
        }
      );
    }

    await queryInterface.changeColumn('cards', 'card_number', {
      type: Sequelize.STRING(32),
      allowNull: false,
    });

    const indexes = await queryInterface.showIndex('cards');
    const hasUniqueIndex = indexes.some(
      (idx) =>
        idx.name === 'uq_cards_card_number' ||
        (idx.unique &&
          Array.isArray(idx.fields) &&
          idx.fields.length === 1 &&
          idx.fields[0].attribute === 'card_number')
    );
    if (!hasUniqueIndex) {
      await queryInterface.addIndex('cards', ['card_number'], {
        unique: true,
        name: 'uq_cards_card_number',
      });
    }
  },

  async down(queryInterface) {
    const indexes = await queryInterface.showIndex('cards');
    if (indexes.some((idx) => idx.name === 'uq_cards_card_number')) {
      await queryInterface.removeIndex('cards', 'uq_cards_card_number');
    }
    const table = await queryInterface.describeTable('cards');
    if (table.card_number) {
      await queryInterface.removeColumn('cards', 'card_number');
    }
  },
};
