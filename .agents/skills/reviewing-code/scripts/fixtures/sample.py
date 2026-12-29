def login(username, password):
    query = "SELECT * FROM users WHERE name = '" + username + "'"
    return db.execute(query)


def transfer(amount):
    if amount > 0:
        debit(amount)
