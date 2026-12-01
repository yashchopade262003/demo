'use strict';

const storageKey = 'bajaj-finserv-cart';
const products = new Map(
    Array.from(document.querySelectorAll('.card[data-product-id]'), (card) => [
        card.dataset.productId,
        card.querySelector('h3').textContent.trim()
    ])
);

const cartOpenButton = document.getElementById('cart-open');
const cartCount = document.getElementById('cart-count');
const cartDialog = document.getElementById('cart-dialog');
const cartCloseButton = document.getElementById('cart-close');
const cartItems = document.getElementById('cart-items');
const cartEmpty = document.getElementById('cart-empty');
const cartSummary = document.getElementById('cart-summary');
const cartClearButton = document.getElementById('cart-clear');
const cartStatus = document.getElementById('cart-status');
const cart = loadCart();

function loadCart() {
    let savedValue;
    try {
        savedValue = localStorage.getItem(storageKey);
    } catch (error) {
        console.error('Unable to access the saved cart.', error);
        cartStatus.textContent = 'Your saved cart could not be accessed in this browser.';
        return new Map();
    }

    if (!savedValue) {
        return new Map();
    }

    let savedCart;
    try {
        savedCart = JSON.parse(savedValue);
    } catch (error) {
        console.error('Unable to parse the saved cart.', error);
        cartStatus.textContent = 'Your saved cart data could not be read.';
        return new Map();
    }

    if (!Array.isArray(savedCart)) {
        cartStatus.textContent = 'Your saved cart data is invalid.';
        return new Map();
    }

    const validEntries = savedCart.filter((entry) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === 'string' &&
        products.has(entry[0]) &&
        Number.isInteger(entry[1]) &&
        entry[1] > 0
    );
    if (validEntries.length !== savedCart.length) {
        cartStatus.textContent = 'Some saved cart items could not be restored.';
    }

    return new Map(validEntries);
}

function saveCart() {
    try {
        localStorage.setItem(storageKey, JSON.stringify(Array.from(cart)));
    } catch (error) {
        console.error('Unable to save the cart.', error);
        cartStatus.textContent = 'Your cart changed, but could not be saved in this browser.';
    }
}

function renderCart() {
    const totalItems = Array.from(cart.values()).reduce((total, quantity) => total + quantity, 0);
    cartCount.textContent = String(totalItems);
    cartOpenButton.setAttribute('aria-label', `Open cart, ${totalItems} ${totalItems === 1 ? 'item' : 'items'}`);
    cartSummary.textContent = `${totalItems} ${totalItems === 1 ? 'product' : 'products'} selected`;
    cartEmpty.hidden = totalItems > 0;
    cartClearButton.disabled = totalItems === 0;
    cartItems.replaceChildren();

    for (const [productId, quantity] of cart) {
        const item = document.createElement('li');
        item.className = 'cart-item';

        const name = document.createElement('span');
        name.className = 'cart-item-name';
        name.textContent = products.get(productId);
        item.append(name);

        const controls = document.createElement('div');
        controls.className = 'cart-item-controls';
        controls.append(
            createCartButton('−', `Decrease ${products.get(productId)} quantity`, productId, 'decrease'),
        );

        const quantityLabel = document.createElement('span');
        quantityLabel.textContent = String(quantity);
        quantityLabel.setAttribute('aria-label', `Quantity: ${quantity}`);
        controls.append(quantityLabel);
        controls.append(
            createCartButton('+', `Increase ${products.get(productId)} quantity`, productId, 'increase'),
            createCartButton('Remove', `Remove ${products.get(productId)} from cart`, productId, 'remove', 'cart-remove')
        );

        item.append(controls);
        cartItems.append(item);
    }
}

function createCartButton(label, accessibleLabel, productId, action, className = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('aria-label', accessibleLabel);
    button.dataset.productId = productId;
    button.dataset.cartAction = action;
    if (className) {
        button.className = className;
    }
    return button;
}

document.getElementById('products').addEventListener('click', (event) => {
    const addButton = event.target.closest('.add-to-cart');
    if (!addButton) {
        return;
    }

    const productId = addButton.dataset.productId;
    if (!products.has(productId)) {
        return;
    }

    cart.set(productId, (cart.get(productId) || 0) + 1);
    saveCart();
    renderCart();
    cartStatus.textContent = `${products.get(productId)} added to cart.`;
});

cartItems.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-cart-action]');
    if (!button) {
        return;
    }

    const { productId, cartAction } = button.dataset;
    const quantity = cart.get(productId);
    if (!quantity) {
        return;
    }

    if (cartAction === 'increase') {
        cart.set(productId, quantity + 1);
    } else if (cartAction === 'decrease' && quantity > 1) {
        cart.set(productId, quantity - 1);
    } else if (cartAction === 'decrease' || cartAction === 'remove') {
        cart.delete(productId);
    }

    saveCart();
    renderCart();
});

cartOpenButton.addEventListener('click', () => cartDialog.showModal());
cartCloseButton.addEventListener('click', () => cartDialog.close());
cartClearButton.addEventListener('click', () => {
    cart.clear();
    saveCart();
    renderCart();
    cartStatus.textContent = 'Cart cleared.';
});

renderCart();
