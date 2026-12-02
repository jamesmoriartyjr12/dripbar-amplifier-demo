"use client";

import Image from "next/image";
import { useEffect, useRef, type Dispatch } from "react";
import { PRODUCTS, addOnById, productPrice } from "@/lib/demo/content";
import { currentLocation, type Action, type DemoState } from "@/lib/demo/state";
import { Close } from "./ui";

const HIDDEN_ON: DemoState["step"][] = [
  "capture",
  "emergency",
  "medical",
  "booked",
];

const Bag = () => (
  <svg
    width={22}
    height={22}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6 8h12l-1 12H7L6 8Z" />
    <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
  </svg>
);

/** Bag icon with the item count; hidden while empty, pops in with the first item. */
export function CartButton({
  count,
  onOpen,
}: {
  count: number;
  onOpen: () => void;
}) {
  return (
    <span className="cart-slot" data-empty={count === 0 || undefined}>
      <button
        type="button"
        className="icon-btn cart-btn"
        aria-label={`Your visit, ${count} ${count === 1 ? "item" : "items"}`}
        aria-haspopup="dialog"
        onClick={onOpen}
      >
        <Bag />
        {count > 0 && (
          <span key={count} className="cart-count" aria-hidden="true">
            {count}
          </span>
        )}
      </button>
    </span>
  );
}

/**
 * The visit cart sheet, plus a fixed top-right cart button on screens that don't place their own
 * (the landing puts one in its header).
 */
export function Cart({
  state,
  dispatch,
}: {
  state: DemoState;
  dispatch: Dispatch<Action>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const location = currentLocation(state);
  const items = [
    ...(state.interest
      ? [{ ...PRODUCTS[state.interest], remove: { type: "setInterest", product: null } as Action }]
      : []),
    ...state.addOns.map((id) => ({ ...addOnById(id), remove: { type: "toggleAddOn", addOn: id } as Action })),
  ];
  const count = items.length;
  const total = items.reduce(
    (sum, item) => sum + (item.priceKey ? location.prices[item.priceKey] : 0),
    0,
  );
  const hidden = HIDDEN_ON.includes(state.step);
  const open = state.cartOpen && !hidden;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const close = () => dispatch({ type: "setCartOpen", open: false });

  return (
    <>
      {!hidden && state.step !== "landing" && (
        <div className="cart-dock">
          <CartButton
            count={count}
            onOpen={() => dispatch({ type: "setCartOpen", open: true })}
          />
        </div>
      )}
      <dialog
        ref={ref}
        className="sheet-dialog"
        aria-labelledby="cart-title"
        onClose={close}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="sheet-body">
          <span className="sheet-handle" aria-hidden="true" />
          <button
            type="button"
            className="icon-btn sheet-close"
            aria-label="Close your visit"
            onClick={close}
          >
            <Close />
          </button>
          <h2 id="cart-title" className="sheet-title">
            Your visit
          </h2>
          {count === 0 ? (
            <p className="sheet-blurb">
              Nothing added yet. Tap + on a drip or shot to add it.
            </p>
          ) : (
            <>
              <ul className="cart-items">
                {items.map((item) => (
                  <li key={item.id} className="cart-item">
                    <span className="cart-thumb">
                      <Image
                        src={item.image}
                        alt={item.alt}
                        width={48}
                        height={48}
                      />
                    </span>
                    <span className="cart-name">{item.name}</span>
                    <span className="cart-price">
                      {productPrice(item, location)}
                    </span>
                    <button
                      type="button"
                      className="cart-remove"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => dispatch(item.remove)}
                    >
                      <Close />
                    </button>
                  </li>
                ))}
              </ul>
              <p className="cart-total">
                <span>Estimated total</span>
                <strong>${total}</strong>
              </p>
              <p className="small" style={{ margin: "4px 0 0" }}>
                Your clinician confirms everything at your visit.
              </p>
            </>
          )}
          {state.step === "landing" ? (
            <button
              type="button"
              className="btn btn-primary btn-block"
              style={{ marginTop: 16 }}
              onClick={() => {
                close();
                dispatch({ type: "bookFromLanding" });
              }}
            >
              Book a drip
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-block"
              style={{ marginTop: 16 }}
              onClick={close}
            >
              Done
            </button>
          )}
        </div>
      </dialog>
    </>
  );
}
