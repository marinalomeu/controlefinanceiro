// Dados fictícios para testes de interface.
import type { AccountWithBalance, Card, Category } from '../lib/types';

export const accountsFixture: AccountWithBalance[] = [
  {
    id: 'acc-pf',
    environment: 'PF',
    bank: 'Inter',
    name: 'Inter PF',
    color: '#ff7a00',
    opening_balance: 0,
    opening_date: '2026-01-01',
    archived_at: null,
    total_balance: 700000,
    reserved_balance: 500000,
    available_balance: 200000,
  },
  {
    id: 'acc-pj',
    environment: 'PJ',
    bank: 'Nubank',
    name: 'Nubank PJ',
    color: '#820ad1',
    opening_balance: 250000,
    opening_date: '2026-01-01',
    archived_at: null,
    total_balance: 250000,
    reserved_balance: 0,
    available_balance: 250000,
  },
];

export const categoriesFixture: Category[] = [
  {
    id: 'cat-casa',
    environment: 'PF',
    parent_id: null,
    name: 'Casa',
    color: '#aaaaaa',
    archived_at: null,
  },
  {
    id: 'cat-luz',
    environment: 'PF',
    parent_id: 'cat-casa',
    name: 'Luz',
    color: '#aaaaaa',
    archived_at: null,
  },
  {
    id: 'cat-velha',
    environment: 'PF',
    parent_id: null,
    name: 'Antiga',
    color: '#aaaaaa',
    archived_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'cat-soft',
    environment: 'PJ',
    parent_id: null,
    name: 'Software',
    color: '#aaaaaa',
    archived_at: null,
  },
];

export const cardsFixture: Card[] = [
  {
    id: 'card-pf',
    environment: 'PF',
    name: 'Inter Black',
    bank: 'Inter',
    color: '#ff7a00',
    closing_day: 10,
    due_day: 17,
    archived_at: null,
  },
];
