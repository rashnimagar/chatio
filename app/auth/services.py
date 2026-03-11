from ..models import User
from ..extensions import db, bcrypt

#checking fr existing user
def check_existing_user(username, email):
    existing_user = User.query.filter_by(username=username, email=email).first()
    if existing_user:
        return True
    return False

#registering the user if not already registered
def register_user(username, email, password):
    if check_existing_user(username, email):
        return None
    
    hashed_password = bcrypt.generate_password_hash(password).decode('utf-8')
    new_user = User(username=username, email=email, password=hashed_password)
    db.session.add(new_user)
    db.session.commit()

    return new_user

#login user if credentials are correct
def authenticate_user(username, password):
    user = User.query.filter_by(username=username).first()
    if user and bcrypt.check_password_hash(user.password, password):
        return user
    return None

#change the password of the user if old password is correct and new password is confirmed
def change_user_password(user_id, old_password, new_password):
    user = User.query.get_or_404(user_id)
    if user and bcrypt.check_password_hash(user.password, old_password):
        hashed_password = bcrypt.generate_password_hash(new_password).decode('utf-8')
        user.password = hashed_password
        db.session.commit()
        return True
    return False

#delete the account of the user with correct password
def delete_user_account(user_id, password):
    user = User.query.get_or_404(user_id)
    if user and bcrypt.check_password_hash(user.password, password):
        db.session.delete(user)
        db.session.commit()
        return True
    return False

#edit/update the profile
def update_profile(user_id, new_username, new_email, new_bio, avatar_filename=None):
    user = User.query.get_or_404(user_id)

    try:
        user.username = new_username
        user.email = new_email
        user.bio = new_bio

        if avatar_filename:
            user.avatar_url = avatar_filename

        db.session.commit()
        return True

    except Exception as e:
        db.session.rollback()
        print(e)
        return False
