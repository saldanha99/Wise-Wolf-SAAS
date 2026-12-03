// Opções com arte do Codex usadas nas missões M03–M09 e nos baús (rpg-revisao/arte/INDICE.md).
import { ANIMAL_IMAGE, COMPANION_IMAGE, PORTRAITS, itemImage } from '../portraits';
import type { Bi, ChooseOption, Picture } from './types';

export const opt = (id: string, en: string, pt: string, icon: string, image?: string): ChooseOption => ({ id, label: { en, pt }, icon, image });

/** Retrato com cartão de nome (só o nome: a frase-alvo nunca aparece pronta). */
export const nameCard = (image: string | undefined, name: string): Picture => ({ image: image ?? '', caption: { en: name, pt: name } });
export const scene = (image: string | undefined, caption?: Bi): Picture => ({ image: image ?? '', caption });

export const IMG = {
  kai: PORTRAITS.kai!, aya: PORTRAITS.aya!, mei: PORTRAITS.mei!, yuki: PORTRAITS.yuki!, kenji: PORTRAITS.kenji!,
  ume: PORTRAITS.ume!, mina: PORTRAITS.mina!, taro: PORTRAITS.taro!, momo: PORTRAITS.momo!, hana: PORTRAITS.hana!,
  fox: ANIMAL_IMAGE.fox, turtle: ANIMAL_IMAGE.turtle, rabbit: ANIMAL_IMAGE.rabbit, chicken: ANIMAL_IMAGE.chicken,
  lumi: COMPANION_IMAGE.lumi, pebble: COMPANION_IMAGE.pebble, sprout: COMPANION_IMAGE.sprout,
  apple: itemImage('maca'), egg: itemImage('ovo'), bread: itemImage('pao-inteiro'), berry: itemImage('berry'), berries: itemImage('berries'),
  basket: itemImage('cesta'), redFlower: itemImage('flor-vermelha'), blueFlower: itemImage('flor-azul'), yellowFlower: itemImage('flor-amarela'),
  greenFlower: itemImage('flor-verde'), redPetal: itemImage('petala-vermelha'), lanternOff: itemImage('lanterna-apagada'), lanternOn: itemImage('lanterna-acesa'),
  key: itemImage('chave-da-ponte'), crystal: itemImage('cristal'), rod: itemImage('vara-de-pesca'), glasses: itemImage('oculos-do-rowan'),
  blueScarf: itemImage('lenco-azul'), greenScarf: itemImage('lenco-verde'), chestOpen: itemImage('bau-aberto'), chestClosed: itemImage('bau-fechado'),
};
