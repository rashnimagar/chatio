from flask import render_template, url_for, redirect, flash, request
from flask_login import login_required, current_user
from . import friends
from ..main import main
from ..models import User, FriendRequest
from ..extensions import db

@friends.route('/explore_friends')
@login_required
def explore_friends():
    #all other users except the current user
    users = User.query.filter(User.id != current_user.id).all()

    #received requests pending
    received_requests = FriendRequest.query.filter_by(receiver_id=current_user.id, status="pending").all()

    #sent requests pending
    sent_requests = FriendRequest.query.filter_by(sender_id=current_user.id, status="pending").all()

    return render_template('explore_friends.html', users=users, received_requests=received_requests, sent_requests=sent_requests)

# Send a friend request
@friends.route('/send/<int:user_id>', methods=['POST'])
@login_required
def send_request(user_id):
    if user_id == current_user.id:
        flash('You cannot send a friend request to yourself.', 'danger')
        return redirect(url_for('friends.explore_friends'))
    
    existing = FriendRequest.query.filter_by(sender_id=current_user.id, receiver_id=user_id).first()
    if existing:
        flash('Friend request already sent.', 'warning')
        return redirect(url_for('friends.explore_friends'))
    
    new_request = FriendRequest(sender_id=current_user.id, receiver_id=user_id, status="pending")
    db.session.add(new_request)
    db.session.commit()
    flash('Friend request sent.', 'success')
    return redirect(url_for('friends.explore_friends'))

# accept a friend request
@friends.route('/accept/<int:request_id>', methods=['POST'])
@login_required
def accept_request(request_id):
    req = FriendRequest.query.get_or_404(request_id)
    if req.receiver_id != current_user.id:
        flash('Unauthorized action.', 'danger')
        return redirect(url_for('friends.explore_friends'))
    
    req.status = "accepted"
    db.session.commit()
    flash(f"You are now friends with {req.sender.username}.", "success")
    return redirect(url_for('friends.explore_friends'))

# reject a friend request
@friends.route('/reject/<int:request_id>', methods=['POST'])
@login_required
def reject_request(request_id):
    req = FriendRequest.query.get_or_404(request_id)
    if req.receiver_id != current_user.id:
        flash('Unauthorized action.', 'danger')
        return redirect(url_for('friends.explore_friends'))
    
    req.status = "rejected"
    db.session.commit()
    flash('Friend request rejected.', 'info')
    return redirect(url_for('friends.explore_friends'))

# cancel sent request
@friends.route('/cancel/<int:request_id>', methods=['POST'])
@login_required
def cancel_request(request_id):
    req = FriendRequest.query.get_or_404(request_id)
    if req.sender_id != current_user.id:
        flash('Unauthorized action.', 'danger')
        return redirect(url_for('friends.explore_friends'))
    
    db.session.delete(req)
    db.session.commit()
    flash('Friend request cancelled.', 'info')
    return redirect(url_for('friends.explore_friends'))
