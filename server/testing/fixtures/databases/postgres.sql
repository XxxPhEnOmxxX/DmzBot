CREATE TABLE customers (id integer PRIMARY KEY, name text NOT NULL);
INSERT INTO customers VALUES (1, 'Conceição'), (2, 'João');
CREATE TABLE orders (id integer PRIMARY KEY, customer_id integer NOT NULL, note text, total numeric(10, 2) NOT NULL, placed date NOT NULL);
INSERT INTO orders VALUES (1, 1, 'entrega às 9h', 1234.50, '2026-01-31'), (2, 2, NULL, 0.05, '2026-02-28'), (3, 1, '', -10.00, '2026-12-23');
CREATE SCHEMA archive;
CREATE TABLE archive.old_orders (id integer PRIMARY KEY, total numeric(10, 2) NOT NULL);
INSERT INTO archive.old_orders VALUES (7, 70.07);
