"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  addToCart,
  clearCartItems,
  getCartServerSnapshot,
  getCartSnapshot,
  removeCartItem,
  subscribeCart,
  updateCartQuantity,
  type AddToCartResult,
  type CartItem,
} from "@/lib/cart-store";

type CartContextValue = {
  authenticated: boolean;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  addItem: (
    item: Omit<CartItem, "quantity">,
    quantity: number
  ) => AddToCartResult;
  updateQuantity: (listingId: string, quantity: number) => void;
  removeItem: (listingId: string) => void;
  clear: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export default function CartProvider({
  authenticated,
  children,
}: {
  authenticated: boolean;
  children: ReactNode;
}) {
  const items = useSyncExternalStore(
    subscribeCart,
    getCartSnapshot,
    getCartServerSnapshot
  );

  const addItem = useCallback(
    (item: Omit<CartItem, "quantity">, quantity: number) =>
      addToCart(item, quantity),
    []
  );
  const updateQuantity = useCallback(
    (listingId: string, quantity: number) =>
      updateCartQuantity(listingId, quantity),
    []
  );
  const removeItem = useCallback(
    (listingId: string) => removeCartItem(listingId),
    []
  );
  const clear = useCallback(() => clearCartItems(), []);

  const value = useMemo<CartContextValue>(() => {
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = Math.round(
      items.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100
    ) / 100;
    return {
      authenticated,
      items,
      itemCount,
      subtotal,
      addItem,
      updateQuantity,
      removeItem,
      clear,
    };
  }, [authenticated, items, addItem, updateQuantity, removeItem, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used inside CartProvider.");
  }
  return context;
}
