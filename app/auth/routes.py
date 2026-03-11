from flask import render_template, url_for, redirect, flash, request, current_app
from . import auth
from ..main import main
from ..models import User
from .forms import RegisterForm, LoginForm, ChangePasswordForm, DeleteAccountForm, EditProfileForm
from .services import check_existing_user, register_user, authenticate_user, change_user_password, delete_user_account, update_profile
from flask_login import login_user, logout_user, login_required, current_user
from werkzeug.utils import secure_filename
from fileinput import filename
import os

@auth.route('/register', methods=['GET', 'POST'])
def register():
    form = RegisterForm()

    if form.validate_on_submit():
        username = form.username.data.strip()
        email = form.email.data.strip()
        password = form.password.data.strip()

        user = register_user(username, email, password)
        if user:
            flash('Registration successful! Please Login', 'success')
            return redirect(url_for('auth.login'))
        
        flash('Username or email already exists. Please try again.', 'danger')
        return redirect(url_for('auth.register'))
    return render_template('register.html', form=form)

#login route after register
@auth.route('/login', methods=['GET', 'POST'])
def login():
    form = LoginForm()
    if form.validate_on_submit():
        username = form.username.data.strip()
        password = form.password.data.strip()

        user = authenticate_user(username, password)
        if user:
            login_user(user)
            flash('Login successful!', 'success')
            return redirect(url_for('main.dashboard'))
            
        flash('Invalid username or password. Please try again.', 'danger')
        return redirect(url_for('auth.login'))

    return render_template('login.html', form=form)

#logout the user 
@auth.route('/logout')
@login_required
def logout():
    logout_user()
    flash("You have been logged out.", 'info')
    return redirect(url_for('main.index'))

#password reset route
@auth.route('/change_password', methods=['GET', 'POST'])
@login_required
def change_password():
    user_id = current_user.id
    form = ChangePasswordForm()

    if form.validate_on_submit():
        old_password = form.old_password.data.strip()
        new_password = form.new_password.data.strip()
        confirm = form.confirm.data.strip()

        if new_password != confirm:
            flash('New password and confirmation do not match. Please try again.', 'danger')
            return redirect(url_for('auth.change_password'))
        
        if change_user_password(user_id, old_password, new_password):
            flash('Password change successful! Please login again.', 'success')
            logout_user()
            return redirect(url_for('auth.login'))
        
        flash('Old password is incorrect. Please try again.', 'danger')
        return redirect(url_for('auth.change_password'))

    return render_template('change_password.html', form=form)

#deleting the whole account of the user if they want to delete it
@auth.route('/delete_account',  methods=['POST', 'GET'])
@login_required
def delete_account():
    form = DeleteAccountForm()

    if request.method == 'GET':
        return render_template('delete_account.html', form=form)

    if form.validate_on_submit():
        password = form.password.data.strip()
        user_id = current_user.id

        if delete_user_account(user_id, password):
            flash('Account deleted successfully. We are sorry to see you go!', 'success')
            logout_user()
            return redirect(url_for('main.index'))
        
        flash('Incorrect password. Please try again.', 'danger')
        return redirect(url_for('auth.delete_account'))
    
# profile route to show the profile of the user
@auth.route('/profile/<int:user_id>', methods=['GET', 'POST'])
@login_required
def profile(user_id):
    user = User.query.get_or_404(user_id)
    return render_template('profile.html', user=user)

@auth.route('/edit_profile', methods=['GET', 'POST'])
@login_required
def edit_profile():
    form = EditProfileForm()
    user = User.query.get_or_404(current_user.id)

    # Pre-fill form on GET
    if request.method == 'GET':
        form.username.data = user.username
        form.email.data = user.email
        form.bio.data = user.bio

    if form.validate_on_submit():
        username = form.username.data.strip()
        email = form.email.data.strip()
        bio = form.bio.data.strip()
        file = form.avatar.data

        avatar_filename = None

        existing_user = User.query.filter(User.username==username, User.email==email, User.id != current_user.id).first()
        if existing_user:
            flash('Username or email already exists. PPlease choose a different one.', 'danger')
            return render_template('edit_profile.html', form=form, user=user)

        if file and file.filename != "":
            filename = secure_filename(file.filename)
            save_path = os.path.join(current_app.config['UPLOAD_FOLDER'], filename)

            #making sure the folder exists
            os.makedirs(os.path.dirname(save_path), exist_ok=True)
            file.save(save_path)
            avatar_filename = filename

        if update_profile(current_user.id, username, email, bio, avatar_filename):
            flash('Profile updated successfully!', 'success')
            return redirect(url_for('auth.profile', user_id=current_user.id))

        flash('Error updating profile. Please try again.', 'danger')

    return render_template('edit_profile.html', form=form, user=user)