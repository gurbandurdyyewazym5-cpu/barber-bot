// Список услуг барбершопа.
// Чтобы изменить услугу или цену, поправьте этот список и перезапустите бота.
// id — короткое имя латиницей (используется внутри кнопок), его лучше не менять
// у услуг, на которые уже есть записи.

const services = [
  { id: 'haircut', name: 'Стрижка', price: 1500 },
  { id: 'beard', name: 'Борода', price: 800 },
  { id: 'combo', name: 'Стрижка + борода', price: 2000 },
  { id: 'kids', name: 'Детская стрижка', price: 1000 },
];

// Валюта, которая выводится рядом с ценой
const CURRENCY = '₽';

function getServiceById(id) {
  return services.find((s) => s.id === id);
}

module.exports = { services, CURRENCY, getServiceById };
